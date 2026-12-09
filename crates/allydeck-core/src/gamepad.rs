#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GamepadEvent {
    Up,
    Down,
    Left,
    Right,
    Confirm,  // A
    Back,     // B
    Details,  // X
    Favorite, // Y
    PrevTab,  // LB
    NextTab,  // RB
    Qam,      // Start / Menu
    Settings, // Back / View
}

/// Native Windows XInput gamepad poller (no browser Gamepad API quirks, works even right after FSE focus).
#[cfg(windows)]
pub fn spawn_xinput_poller<F>(on_event: F)
where
    F: Fn(GamepadEvent) + Send + 'static,
{
    use std::thread;
    use std::time::{Duration, Instant};
    use windows::Win32::UI::Input::XboxController::{
        XInputGetState, XINPUT_GAMEPAD_A, XINPUT_GAMEPAD_B, XINPUT_GAMEPAD_BACK,
        XINPUT_GAMEPAD_DPAD_DOWN, XINPUT_GAMEPAD_DPAD_LEFT, XINPUT_GAMEPAD_DPAD_RIGHT,
        XINPUT_GAMEPAD_DPAD_UP, XINPUT_GAMEPAD_LEFT_SHOULDER, XINPUT_GAMEPAD_RIGHT_SHOULDER,
        XINPUT_GAMEPAD_START, XINPUT_GAMEPAD_X, XINPUT_GAMEPAD_Y, XINPUT_STATE,
    };

    const DEADZONE: i16 = 14000;

    thread::Builder::new()
        .name("xinput-poller".to_string())
        .spawn(move || {
            let mut prev_buttons = 0u16;
            let mut last_dir = (0i8, 0i8);
            let mut last_dir_time = Instant::now();

            loop {
                thread::sleep(Duration::from_millis(16));

                let mut active_state: Option<XINPUT_STATE> = None;
                for idx in 0..4u32 {
                    let mut st = XINPUT_STATE::default();
                    let res = unsafe { XInputGetState(idx, &mut st) };
                    if res == 0 {
                        active_state = Some(st);
                        break;
                    }
                }

                let Some(st) = active_state else {
                    prev_buttons = 0;
                    last_dir = (0, 0);
                    continue;
                };

                let gp = st.Gamepad;
                let btns = gp.wButtons.0;
                let pressed = btns & !prev_buttons;
                prev_buttons = btns;

                if (pressed & XINPUT_GAMEPAD_A.0) != 0 {
                    on_event(GamepadEvent::Confirm);
                }
                if (pressed & XINPUT_GAMEPAD_B.0) != 0 {
                    on_event(GamepadEvent::Back);
                }
                if (pressed & XINPUT_GAMEPAD_X.0) != 0 {
                    on_event(GamepadEvent::Details);
                }
                if (pressed & XINPUT_GAMEPAD_Y.0) != 0 {
                    on_event(GamepadEvent::Favorite);
                }
                if (pressed & XINPUT_GAMEPAD_LEFT_SHOULDER.0) != 0 {
                    on_event(GamepadEvent::PrevTab);
                }
                if (pressed & XINPUT_GAMEPAD_RIGHT_SHOULDER.0) != 0 {
                    on_event(GamepadEvent::NextTab);
                }
                if (pressed & XINPUT_GAMEPAD_START.0) != 0 {
                    on_event(GamepadEvent::Qam);
                }
                if (pressed & XINPUT_GAMEPAD_BACK.0) != 0 {
                    on_event(GamepadEvent::Settings);
                }

                // Directional input (D-Pad + Left Stick with repeat delay)
                let mut dx = 0i8;
                let mut dy = 0i8;
                if (btns & XINPUT_GAMEPAD_DPAD_LEFT.0) != 0 || gp.sThumbLX < -DEADZONE {
                    dx = -1;
                } else if (btns & XINPUT_GAMEPAD_DPAD_RIGHT.0) != 0 || gp.sThumbLX > DEADZONE {
                    dx = 1;
                }
                if (btns & XINPUT_GAMEPAD_DPAD_UP.0) != 0 || gp.sThumbLY > DEADZONE {
                    dy = -1;
                } else if (btns & XINPUT_GAMEPAD_DPAD_DOWN.0) != 0 || gp.sThumbLY < -DEADZONE {
                    dy = 1;
                }

                let cur_dir = (dx, dy);
                if cur_dir != (0, 0) {
                    let repeat = if cur_dir == last_dir {
                        Duration::from_millis(165)
                    } else {
                        Duration::from_millis(0)
                    };
                    if cur_dir != last_dir || last_dir_time.elapsed() >= repeat {
                        if dx < 0 {
                            on_event(GamepadEvent::Left);
                        } else if dx > 0 {
                            on_event(GamepadEvent::Right);
                        }
                        if dy < 0 {
                            on_event(GamepadEvent::Up);
                        } else if dy > 0 {
                            on_event(GamepadEvent::Down);
                        }
                        last_dir = cur_dir;
                        last_dir_time = Instant::now();
                    }
                } else {
                    last_dir = (0, 0);
                }
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn spawn_xinput_poller<F>(_on_event: F)
where
    F: Fn(GamepadEvent) + Send + 'static,
{
}
