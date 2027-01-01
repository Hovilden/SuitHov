#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let Some(pos) = args.iter().position(|a| a == "--build-seed") {
        let Some(output) = args.get(pos + 1) else {
            eprintln!("Uso: suithov --build-seed <ruta.json>");
            std::process::exit(2);
        };
        if let Err(err) = suithov_lib::build_seed_cli(output) {
            eprintln!("Error generando la semilla: {err}");
            std::process::exit(1);
        }
        return;
    }
    suithov_lib::run();
}
