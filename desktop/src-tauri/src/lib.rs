use tauri_plugin_dialog::DialogExt;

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
        .invoke_handler(tauri::generate_handler![save_file])
        .run(tauri::generate_context!())
        .expect("차곡을 열지 못했습니다");
}
