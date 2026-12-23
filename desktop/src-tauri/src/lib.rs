use std::sync::Mutex;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::{Update, UpdaterExt};

/// 확인해 둔 새 버전과 받아 둔 파일. 화면에 알린 바로 그 버전만 설치하려고 들고 있는다.
#[derive(Default)]
struct Found(Mutex<Option<Update>>, Mutex<Option<(Update, Vec<u8>)>>);

/// 새 버전이 있으면 그 번호를 돌려준다. 내려받지는 않는다.
#[tauri::command]
async fn check_update(app: tauri::AppHandle, found: tauri::State<'_, Found>) -> Result<Option<String>, String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let version = update.as_ref().map(|u| u.version.clone());
    *found.0.lock().unwrap() = update;
    Ok(version)
}

/// 확인해 둔 새 버전을 받아 둔다. 서명이 맞지 않으면 오류가 난다. 아직 설치하지 않는다.
#[tauri::command]
async fn download_update(found: tauri::State<'_, Found>) -> Result<(), String> {
    let update = found.0.lock().unwrap().clone().ok_or("확인한 새 버전이 없습니다")?;
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    *found.1.lock().unwrap() = Some((update, bytes));
    Ok(())
}

/// 받아 둔 새 버전을 설치하고 다시 연다. 화면 코드는 부르기 바로 전에 장부를 저장한다.
#[tauri::command]
async fn install_update(app: tauri::AppHandle, found: tauri::State<'_, Found>) -> Result<(), String> {
    let (update, bytes) = found.1.lock().unwrap().take().ok_or("받아 둔 새 버전이 없습니다")?;
    update.install(bytes).map_err(|e| e.to_string())?;
    app.restart()
}

/// 저장할 곳을 묻고 파일을 쓴다. 화면 코드는 파일 이름과 내용만 정하고, 위치는 사용자가 고른다.
/// 취소하면 false.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, name: String, data: String) -> Result<bool, String> {
    let Some(picked) = app.dialog().file().set_file_name(&name).blocking_save_file() else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    std::fs::write(path, data).map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn run() {
    let builder = tauri::Builder::default();

    // 윈도우에서 두 번 열면 같은 장부를 둘이 고치게 된다 — 이미 열린 창을 앞으로 가져온다
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        use tauri::Manager;
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Found::default())
        .invoke_handler(tauri::generate_handler![save_file, check_update, download_update, install_update])
        .run(tauri::generate_context!())
        .expect("차곡을 열지 못했습니다");
}
