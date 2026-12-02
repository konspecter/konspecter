//! The macOS menu bar: Tauri's default menu with Paste and Match Style (⌘⇧V)
//! added to Edit. WebKit pastes plain text only through that menu action, so
//! without it ⌘⇧V does nothing; WebView2 on Windows handles Ctrl+Shift+V itself.

use objc2::msg_send;
use objc2::runtime::AnyObject;
use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind};
use tauri::{AppHandle, Manager, Runtime};

const PASTE_PLAIN: &str = "paste-plain";

/// Where Paste and Match Style goes in Edit: right after Paste.
const PASTE_PLAIN_POSITION: usize = 6;

/// The default menu with Paste and Match Style in Edit.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let paste_plain = MenuItem::with_id(
        app,
        PASTE_PLAIN,
        "Paste and Match Style",
        true,
        Some("Cmd+Shift+V"),
    )?;
    for item in menu.items()? {
        if let MenuItemKind::Submenu(submenu) = item
            && submenu.text()? == "Edit"
        {
            let position = PASTE_PLAIN_POSITION.min(submenu.items()?.len());
            submenu.insert(&paste_plain, position)?;
        }
    }
    Ok(menu)
}

/// Runs the menu's own items.
pub fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() == PASTE_PLAIN {
        paste_as_plain_text(app);
    }
}

/// Sends `pasteAsPlainText:` to the focused window's web view, as Safari's
/// Paste and Match Style does: WebKit then fires a `paste` event that carries
/// the clipboard's plain text only, and the editors paste that.
fn paste_as_plain_text<R: Runtime>(app: &AppHandle<R>) {
    let focused = app
        .webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false));
    let Some(window) = focused else {
        return;
    };
    let result = window.with_webview(|webview| {
        let view = webview.inner().cast::<AnyObject>();
        let none: *const AnyObject = std::ptr::null();
        // SAFETY: `with_webview` runs this on the main thread with the
        // window's live WKWebView, which implements `pasteAsPlainText:`.
        unsafe {
            let _: () = msg_send![view, pasteAsPlainText: none];
        }
    });
    if let Err(error) = result {
        eprintln!("paste and match style: {error}");
    }
}
