#![allow(unused_imports)]
//! Generated Wayland client bindings for River's 0.4+ protocol suite:
//! - `river-window-management-v1`
//! - `river-xkb-bindings-v1`
//! - `river-layer-shell-v1`

pub mod river_window_management_v1 {
    use wayland_client;
    use wayland_client::protocol::*;

    pub mod __interfaces {
        use wayland_client::backend as wayland_backend;
        use wayland_client::protocol::__interfaces::*;
        wayland_scanner::generate_interfaces!("protocols/river-window-management-v1.xml");
    }
    use self::__interfaces::*;

    wayland_scanner::generate_client_code!("protocols/river-window-management-v1.xml");
}

pub mod river_xkb_bindings_v1 {
    use super::river_window_management_v1::river_seat_v1;
    use wayland_client;
    use wayland_client::protocol::*;

    pub mod __interfaces {
        use super::super::river_window_management_v1::__interfaces::*;
        use wayland_client::backend as wayland_backend;
        use wayland_client::protocol::__interfaces::*;
        wayland_scanner::generate_interfaces!("protocols/river-xkb-bindings-v1.xml");
    }
    use self::__interfaces::*;

    wayland_scanner::generate_client_code!("protocols/river-xkb-bindings-v1.xml");
}

pub mod river_layer_shell_v1 {
    use super::river_window_management_v1::{river_output_v1, river_seat_v1};
    use wayland_client;
    use wayland_client::protocol::*;

    pub mod __interfaces {
        use super::super::river_window_management_v1::__interfaces::*;
        use wayland_client::backend as wayland_backend;
        use wayland_client::protocol::__interfaces::*;
        wayland_scanner::generate_interfaces!("protocols/river-layer-shell-v1.xml");
    }
    use self::__interfaces::*;

    wayland_scanner::generate_client_code!("protocols/river-layer-shell-v1.xml");
}
