//! Windows notifications. Each one takes the place of the last, and none makes a sound.

use std::path::Path;

/// `picture` is a file on this PC, because Windows shows no others for this kind of app.
#[cfg(windows)]
pub fn show(identifier: &str, title: &str, text: &str, picture: Option<&Path>) {
    use windows::core::{Interface, Result, HSTRING};
    use windows::Data::Xml::Dom::{XmlDocument, XmlElement};
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

    let send = || -> Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(
            r#"<toast><visual><binding template="ToastGeneric"><text/><text/><image placement="appLogoOverride"/></binding></visual><audio silent="true"/></toast>"#,
        ))?;
        let words = xml.GetElementsByTagName(&HSTRING::from("text"))?;
        words.Item(0)?.SetInnerText(&HSTRING::from(title))?;
        words.Item(1)?.SetInnerText(&HSTRING::from(text))?;
        let image = xml.GetElementsByTagName(&HSTRING::from("image"))?.Item(0)?;
        match picture {
            Some(path) => image
                .cast::<XmlElement>()?
                .SetAttribute(&HSTRING::from("src"), &HSTRING::from(path.as_os_str()))?,
            None => {
                image.ParentNode()?.RemoveChild(&image)?;
            }
        }
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        toast.SetTag(&HSTRING::from("now"))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(identifier))?.Show(&toast)
    };
    if let Err(error) = send() {
        eprintln!("Windows showed no notification: {error}");
    }
}

#[cfg(not(windows))]
pub fn show(_: &str, _: &str, _: &str, _: Option<&Path>) {}
