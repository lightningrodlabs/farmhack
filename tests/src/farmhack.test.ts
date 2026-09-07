import { assert, test } from 'vitest';

import { dhtSync, runScenario } from '@holochain-open-dev/tryorama';
import { ActionHash, Record } from '@holochain/client';
import { decode } from '@msgpack/msgpack';

import {
  appSource,
  createTool,
  getAllTools,
  getTool,
  sampleProxyAgent,
  sampleTool,
} from './common.js';

const decodeEntry = (record: Record): any => decode((record.entry as any).Present.entry);

// This file did not exist on the 0.6 line -- farmhack shipped with no tests at all -- and
// was written as part of the Holochain 0.7 upgrade. It exercises the `farmhack`
// coordinator's externs end to end on hdk 0.7 across two conductors, and it reaches
// `farmhack_integrity`'s `validate` callback on every arm the coordinator can author.
//
// Do not trust the per-step notes below on faith. They are mutation-verified: making
// `validate_create_tool` return `Ok(ValidateCallbackResult::Invalid(...))` makes the
// create step FAIL at commit time. If the manifest wiring in
// dnas/farmhack/workdir/dna.yaml ever changes, re-run that mutation before believing
// this file again -- a coordinator whose `dependencies:` names the wrong integrity zome
// still compiles, packs, installs and passes a green test run, while every entry and
// link it writes is attributed to the other zome and its validation never runs.
//
// Both agents hold a full arc in this scenario, so each is an authority for every op;
// "author path" vs "authority path" below describes which validation arm runs, not which
// conductor runs it.
test('tools, notes, proxy agents and relations across two agents', async () => {
  await runScenario(async (scenario) => {
    const [alice, bob] = await scenario.addPlayersWithApps([appSource(), appSource()]);
    await scenario.shareAllAgents();

    const dnaHash = alice.cells[0].cell_id[0];

    // Nothing there yet.
    assert.equal((await getAllTools(bob.cells[0])).length, 0);

    // Alice creates a Tool. Author/record-authority path: OpRecord::CreateEntry and
    // OpRecord::CreateLink (AllTools). Entry- and link-authority paths:
    // OpEntry::CreateEntry -> validate_create_tool, and OpLink::CreateLink.
    const created: Record = await createTool(alice.cells[0]);
    assert.ok(created);
    const toolHash: ActionHash = created.signed_action.hashed.hash;

    // Gate G2b, asserted rather than assumed. dnas/farmhack/workdir/dna.yaml lists the
    // integrity zomes as profiles_integrity (0), file_storage_integrity (1),
    // farmhack_integrity (2), and gives the `farmhack` coordinator
    // `dependencies: [farmhack_integrity]`. If that dependency ever named a different
    // zome, this entry would be committed under that zome's index instead and
    // farmhack_integrity's validate would never see it.
    const entryType: any = (created.signed_action.hashed.content as any).data.entry_type;
    assert.equal(
      entryType.App.zome_index,
      2,
      'Tool must be committed under farmhack_integrity (index 2 in dna.yaml integrity:); ' +
        'a different index means the farmhack coordinator depends on the wrong integrity zome',
    );

    await dhtSync([alice, bob], dnaHash);

    // Bob validated and integrated both the entry and the collection link.
    const allTools = await getAllTools(bob.cells[0]);
    assert.equal(allTools.length, 1);
    assert.deepEqual(decodeEntry(allTools[0].record), sampleTool());

    // Alice updates it. Author/record-authority path: OpRecord::UpdateEntry plus
    // OpRecord::CreateLink (ToolUpdates). Entry-, update- and link-authority paths:
    // OpEntry::UpdateEntry -> validate_create_tool, OpUpdate::Entry, OpLink::CreateLink.
    const updatedTool = sampleTool({ title: 'Broadfork Mk II', status: 'In Use' });
    const updated: Record = await alice.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'update_tool',
      payload: {
        original_tool_hash: toolHash,
        previous_tool_hash: toolHash,
        updated_tool: updatedTool,
      },
    });
    assert.ok(updated);

    await dhtSync([alice, bob], dnaHash);

    const afterUpdate = await getTool(bob.cells[0], toolHash);
    assert.ok(afterUpdate);
    assert.deepEqual(decodeEntry(afterUpdate!), updatedTool);

    // Alice creates a Note against the tool, and a Relation linking the two.
    // create_relations goes through create_link_relaxed (ChainTopOrdering::Relaxed) with
    // a msgpack'd RelationContent as the LinkTag, so it also covers the Relations link
    // type and convert_relation_tag on the read side.
    const note: Record = await alice.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'create_note',
      payload: { text: 'Works well in clay', tool: toolHash, tags: [], pic: null, trashed: false },
    });
    assert.ok(note);
    const noteHash: ActionHash = note.signed_action.hashed.hash;

    await alice.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'create_relations',
      payload: [{ src: toolHash, dst: noteHash, content: { path: 'tool.note', data: '' } }],
    });

    await dhtSync([alice, bob], dnaHash);

    const relations: any[] = await bob.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'get_relations_extern',
      payload: toolHash,
    });
    assert.equal(relations.length, 1);
    assert.equal(relations[0].relation.content.path, 'tool.note');

    // Alice creates a ProxyAgent. Same four validation paths as the Tool create, through
    // validate_create_proxy_agent and the AllProxyAgents link type.
    const proxy: Record = await alice.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'create_proxy_agent',
      payload: sampleProxyAgent(),
    });
    assert.ok(proxy);

    await dhtSync([alice, bob], dnaHash);

    const proxies: any[] = await bob.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'get_all_proxy_agents',
      payload: null,
    });
    assert.equal(proxies.length, 1);
    assert.deepEqual(decodeEntry(proxies[0].record), sampleProxyAgent());

    // Alice deletes the note. Author/record-authority path: OpRecord::DeleteEntry.
    // Delete-authority path: OpDelete. This step asserts that the delete commits and
    // validates on both agents; it does not assert what get_note returns afterwards.
    //
    // NOT covered, and it cannot be: farmhack_integrity's four delete-link validators in
    // proxy_agent.rs are the only two functions in the zome that can return Invalid, and
    // lib.rs never calls them -- its OpLink::DeleteLink arm returns Valid for all six
    // link types directly. delete_relations does call delete_link, so the arm itself runs,
    // but there is no reject path to drive.
    const deleteHash: ActionHash = await alice.cells[0].callZome({
      zome_name: 'farmhack',
      fn_name: 'delete_note',
      payload: noteHash,
    });
    assert.ok(deleteHash);

    await dhtSync([alice, bob], dnaHash);
  });
});
