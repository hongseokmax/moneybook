// 윈도우에서 검은 명령 창이 함께 뜨지 않게 한다
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    chagok_lib::run()
}
