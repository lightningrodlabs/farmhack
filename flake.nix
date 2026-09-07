{
  description = "Flake for FarmHack (Holochain 0.7) development";

  # Holochain 0.7 dev shell. holonix main-0.7 supplies the whole Holochain
  # toolchain — holochain, hc, lair-keystore, hc-scaffold and
  # kitsune2-bootstrap-srv — plus the Rust toolchain with the wasm32 target.
  #
  # The 0.6 flake pulled a Tauri dev shell from p2p-shipyard
  # (darksoil-studio/tauri-plugin-holochain, branch main-0.6) and an unused
  # `scaffolding` input. Tauri is deferred to Phase F of the 0.7 upgrade and
  # `src-tauri` is excluded from the cargo workspace, so both are dropped here:
  # they were pure evaluation risk for a target nothing in Phases A-E builds.
  inputs = {
    holonix.url = "github:holochain/holonix?ref=main-0.7";

    nixpkgs.follows = "holonix/nixpkgs";
    flake-parts.follows = "holonix/flake-parts";
  };

  outputs = inputs@{ flake-parts, ... }: flake-parts.lib.mkFlake { inherit inputs; } {
    systems = builtins.attrNames inputs.holonix.devShells;
    perSystem = { inputs', pkgs, ... }: {
      formatter = pkgs.nixpkgs-fmt;

      devShells.default = pkgs.mkShell {
        inputsFrom = [ inputs'.holonix.devShells.default ];

        packages = (with inputs'.holonix.packages; [
          holochain
          bootstrap-srv
          lair-keystore
          hc
          hn-introspect
          rust # Rust with the wasm32-unknown-unknown target for zome builds
        ]) ++ (with pkgs; [
          nodejs_24 # For UI development
          binaryen # wasm-opt, for the optimised canonical zome build
        ]);

        shellHook = ''
          export PS1='\[\033[1;34m\][farmhack-0.7:\w]\$\[\033[0m\] '
        '';
      };
    };
  };
}
