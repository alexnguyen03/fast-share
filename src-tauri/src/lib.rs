mod adapters;
#[cfg(target_os = "android")]
mod android_bridge;
mod commands;
mod domain;
mod ports;
mod runtime;
mod use_cases;

#[cfg(not(any(target_os = "ios", target_os = "android")))]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(not(any(target_os = "ios", target_os = "android")))]
use tauri::Manager;

#[cfg(not(any(target_os = "ios", target_os = "android")))]
static QUIT: AtomicBool = AtomicBool::new(false);

#[cfg(not(any(target_os = "ios", target_os = "android")))]
static MOVE_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[cfg(not(any(target_os = "ios", target_os = "android")))]
static MOVE_WORKER: AtomicBool = AtomicBool::new(false);

pub(crate) fn request_quit(app: &tauri::AppHandle) {
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        QUIT.store(true, Ordering::Relaxed);
    }
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol(
            commands::image_protocol::SCHEME,
            |ctx, request, responder| {
                let app = ctx.app_handle().clone();
                let path = request.uri().path().to_string();
                // file reads and thumbnail decoding stay off the main thread on the bounded pool
                tauri::async_runtime::spawn_blocking(move || {
                    responder.respond(commands::image_protocol::respond(&app, &path));
                });
            },
        )
        .setup(|app| {
            #[cfg(mobile)]
            {
                app.handle().plugin(tauri_plugin_barcode_scanner::init())?;
                app.handle().plugin(tauri_plugin_haptics::init())?;
            }
            // iOS: the web view's scroll view insets the page by the safe areas, so the page ends
            // above the home indicator and the strip below shows the web view's white backing.
            // Let the page fill the screen; the CSS pads with env(safe-area-inset-*) itself.
            #[cfg(target_os = "ios")]
            if let Some(window) = tauri::Manager::get_webview_window(app, "main") {
                let _ = window.with_webview(|webview| {
                    use objc2::msg_send;
                    use objc2::runtime::AnyObject;
                    const NEVER: isize = 2; // UIScrollViewContentInsetAdjustmentBehavior.never
                    // SAFETY: inner() is the live WKWebView; scrollView is never nil on it.
                    unsafe {
                        let web_view = &*(webview.inner() as *const AnyObject);
                        let scroll: *mut AnyObject = msg_send![web_view, scrollView];
                        if let Some(scroll) = scroll.as_ref() {
                            let _: () = msg_send![scroll, setContentInsetAdjustmentBehavior: NEVER];
                        }
                    }
                });
            }
            runtime::start(app.handle().clone()).map_err(
                |error| -> Box<dyn std::error::Error> { std::io::Error::other(error).into() },
            )?;
            #[cfg(not(any(target_os = "ios", target_os = "android")))]
            {
                if let (Some(window), Some(shared)) = (
                    app.get_webview_window("main"),
                    app.try_state::<runtime::SharedHost>(),
                ) {
                    commands::apply_initial_window_prefs(&window, &shared);
                }
                use tauri_plugin_global_shortcut::{
                    Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
                };
                let summon = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
                app.handle().plugin(
                    tauri_plugin_global_shortcut::Builder::new()
                        .with_handler(move |app, shortcut, event| {
                            if shortcut == &summon && event.state() == ShortcutState::Pressed {
                                commands::summon_or_hide(app);
                            }
                        })
                        .build(),
                )?;
                // Another app may own the combination already; the app still works without it.
                if let Err(error) = app.global_shortcut().register(summon) {
                    eprintln!("global shortcut Ctrl+Shift+Space not registered: {error}");
                }

                let open = tauri::menu::MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
                let exit = tauri::menu::MenuItem::with_id(app, "exit", "Exit", true, None::<&str>)?;
                let menu = tauri::menu::Menu::with_items(app, &[&open, &exit])?;
                if let Some(icon) = app.default_window_icon() {
                    let _ = tauri::tray::TrayIconBuilder::new()
                        .icon(icon.clone())
                        .tooltip("TossIt")
                        .menu(&menu)
                        .show_menu_on_left_click(false)
                        .on_menu_event(|app, event| {
                            if event.id.as_ref() == "exit" {
                                QUIT.store(true, Ordering::Relaxed);
                                app.exit(0);
                                return;
                            }
                            show_main(app);
                        })
                        .on_tray_icon_event(|tray, event| {
                            if let tauri::tray::TrayIconEvent::Click {
                                button: tauri::tray::MouseButton::Left,
                                button_state: tauri::tray::MouseButtonState::Up,
                                ..
                            } = event
                            {
                                show_main(tray.app_handle());
                            }
                        })
                        .build(app)?;
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                #[cfg(not(any(target_os = "ios", target_os = "android")))]
                {
                    // Only the main window hides to the tray. Other windows (the image preview)
                    // must really close, or the next "open preview" finds a hidden one.
                    if QUIT.load(Ordering::Relaxed) || window.label() != "main" {
                        return;
                    }
                    let close_to_tray = window
                        .app_handle()
                        .try_state::<runtime::SharedHost>()
                        .and_then(|shared| {
                            shared.lock().ok().and_then(|h| {
                                use crate::ports::Store;
                                h.store.load_settings().ok().map(|s| s.close_to_tray)
                            })
                        })
                        .unwrap_or(true);
                    if close_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    } else {
                        QUIT.store(true, Ordering::Relaxed);
                    }
                }
                #[cfg(any(target_os = "ios", target_os = "android"))]
                {
                    let _ = (api, window);
                }
            }
            tauri::WindowEvent::Moved(_) => {
                #[cfg(not(any(target_os = "ios", target_os = "android")))]
                {
                    if window.label() != "main" {
                        return;
                    }
                    MOVE_SEQ.fetch_add(1, Ordering::SeqCst);
                    if MOVE_WORKER.swap(true, Ordering::SeqCst) {
                        return;
                    }
                    let app = window.app_handle().clone();
                    std::thread::spawn(move || loop {
                        let seq = MOVE_SEQ.load(Ordering::SeqCst);
                        std::thread::sleep(std::time::Duration::from_millis(120));
                        while adapters::is_mouse_button_down() {
                            std::thread::sleep(std::time::Duration::from_millis(40));
                        }
                        std::thread::sleep(std::time::Duration::from_millis(60));
                        if MOVE_SEQ.load(Ordering::SeqCst) != seq {
                            continue;
                        }
                        if let (Some(win), Some(shared)) = (
                            app.get_webview_window("main"),
                            app.try_state::<runtime::SharedHost>(),
                        ) {
                            commands::handle_window_moved(&win, &shared);
                        }
                        MOVE_WORKER.store(false, Ordering::SeqCst);
                        if MOVE_SEQ.load(Ordering::SeqCst) != seq
                            && !MOVE_WORKER.swap(true, Ordering::SeqCst)
                        {
                            continue;
                        }
                        break;
                    });
                }
            }
            _ => {}
        })
        .invoke_handler(commands::invoke_handler())
        .run(tauri::generate_context!())
        .expect("error while running TossIt");
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
fn show_main(app: &tauri::AppHandle) {
    if let Some(batch_id) = adapters::take_last_notified_batch() {
        adapters::focus_batch(app, &batch_id);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
