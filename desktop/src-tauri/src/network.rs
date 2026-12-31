//! What kind of connection there is. Windows says when it changes, so asking is free.

use std::sync::atomic::{AtomicBool, Ordering};

static METERED: AtomicBool = AtomicBool::new(false);

/// Windows calls a connection metered when its data is limited or costs money.
pub fn metered() -> bool {
    METERED.load(Ordering::Relaxed)
}

#[cfg(windows)]
fn look() -> bool {
    use windows::Networking::Connectivity::{NetworkConnectivityLevel, NetworkCostType, NetworkInformation};
    let Ok(profile) = NetworkInformation::GetInternetConnectionProfile() else {
        return false;
    };
    let cost = profile.GetConnectionCost().and_then(|cost| cost.NetworkCostType());
    let metered = cost.is_ok_and(|cost| cost == NetworkCostType::Fixed || cost == NetworkCostType::Variable);
    METERED.store(metered, Ordering::Relaxed);
    // Behind some firewalls Windows wrongly reports less than full access.
    profile
        .GetNetworkConnectivityLevel()
        .is_ok_and(|level| level != NetworkConnectivityLevel::None)
}

/// Calls `changed` now and at every change, with whether there is a connection.
pub fn follow(changed: impl Fn(bool) + Send + Sync + 'static) {
    #[cfg(windows)]
    {
        use windows::Networking::Connectivity::{NetworkInformation, NetworkStatusChangedEventHandler};
        changed(look());
        let handler = NetworkStatusChangedEventHandler::new(move |_| {
            changed(look());
            Ok(())
        });
        if let Err(error) = NetworkInformation::NetworkStatusChanged(&handler) {
            eprintln!("Changes of the connection go unnoticed: {error}");
        }
    }
    #[cfg(not(windows))]
    changed(true);
}
