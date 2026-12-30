//! 휴대폰이 담아 둔 카드 알림을 화면에 건네준다.
//! 담는 쪽은 안드로이드 CardAlertListener.kt, 아이폰 CardAlertIntent.swift. 알림 하나가 파일 하나다.
//! 화면이 장부에 적은 것을 확인한 뒤에만 지우므로, 중간에 꺼져도 잃지 않는다.
use std::{fs, path::PathBuf};
use tauri::Manager;

#[derive(serde::Serialize)]
pub struct Alert {
    id: String,
    data: String,
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("card-alerts"))
}

/// 폴더 밖의 파일을 가리키지 못하게 영문·숫자·-만 받는다.
fn safe(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// 담긴 알림을 오래된 것부터 최대 200개 돌려준다.
#[tauri::command]
pub async fn alerts_list(app: tauri::AppHandle) -> Result<Vec<Alert>, String> {
    let entries = match fs::read_dir(folder(&app)?) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    let mut files: Vec<_> = entries
        .flatten()
        .filter_map(|f| {
            let id = f.file_name().to_str()?.strip_suffix(".json")?.to_string();
            let time = f.metadata().ok()?.modified().ok()?;
            safe(&id).then(|| (time, id, f.path()))
        })
        .collect();
    files.sort();
    Ok(files
        .into_iter()
        .take(200)
        .filter_map(|(_, id, path)| Some(Alert { id, data: fs::read_to_string(path).ok()? }))
        .collect())
}

/// 처리한 알림을 지운다.
#[tauri::command]
pub async fn alerts_ack(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    let dir = folder(&app)?;
    for id in ids.iter().filter(|id| safe(id)) {
        match fs::remove_file(dir.join(format!("{id}.json"))) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
    }
    Ok(())
}

/// 읽지 않을 앱의 목록을 적어 둔다. 안드로이드의 알림 읽기가 이 파일을 본다.
#[tauri::command]
pub async fn alerts_off(app: tauri::AppHandle, apps: Vec<String>) -> Result<(), String> {
    let dir = folder(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join("off.txt"), apps.join("\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::safe;
    #[test]
    fn id_stays_inside_folder() {
        assert!(safe("3f2a-9b"));
        for bad in ["", "../x", "a/b", "a.b", "a\\b", "가"] {
            assert!(!safe(bad), "{bad}");
        }
    }
}
