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
    PrevTab,   // LB
    NextTab,   // RB
    FastLeft,  // LT (jump 5 cards left)
    FastRight, // RT (jump 5 cards right)
    CycleSort, // R3 (cycle sort order)
    Qam,       // Start / Menu
    Settings,  // Back / View
}

/// Native Windows XInput gamepad poller (merges all 4 slots and gates on foreground PID
/// so in-game inputs never bleed into AllyDeck).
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
        XINPUT_GAMEPAD_RIGHT_THUMB, XINPUT_GAMEPAD_START, XINPUT_GAMEPAD_X, XINPUT_GAMEPAD_Y,
        XINPUT_STATE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    const DEADZONE: i16 = 14000;
    let my_pid = std::process::id();

    thread::Builder::new()
        .name("xinput-poller".to_string())
        .spawn(move || {
            let mut prev_buttons = 0u16;
            let mut prev_lt = false;
            let mut prev_rt = false;
            let mut last_dir = (0i8, 0i8);
            let mut last_dir_time = Instant::now();

            loop {
                thread::sleep(Duration::from_millis(16));

                // Only process XInput while AllyDeck owns the foreground window
                let is_foreground = unsafe {
                    let fg = GetForegroundWindow();
                    if fg.0.is_null() {
                        false
                    } else {
                        let mut fg_pid = 0u32;
                        GetWindowThreadProcessId(fg, Some(&mut fg_pid));
                        fg_pid == my_pid
                    }
                };
                if !is_foreground {
                    prev_buttons = 0xFFFF;
                    last_dir = (0, 0);
                    continue;
                }

                // Merge all 4 XInput controller slots (0..4) instead of stopping at slot 0
                let mut any_connected = false;
                let mut btns = 0u16;
                let mut lt_down = false;
                let mut rt_down = false;
                let mut best_lx = 0i16;
                let mut best_ly = 0i16;

                for idx in 0..4u32 {
                    let mut st = XINPUT_STATE::default();
                    let res = unsafe { XInputGetState(idx, &mut st) };
                    if res == 0 {
                        any_connected = true;
                        btns |= st.Gamepad.wButtons.0;
                        if st.Gamepad.bLeftTrigger > 120 {
                            lt_down = true;
                        }
                        if st.Gamepad.bRightTrigger > 120 {
                            rt_down = true;
                        }
                        if st.Gamepad.sThumbLX.saturating_abs() > best_lx.saturating_abs() {
                            best_lx = st.Gamepad.sThumbLX;
                        }
                        if st.Gamepad.sThumbLY.saturating_abs() > best_ly.saturating_abs() {
                            best_ly = st.Gamepad.sThumbLY;
                        }
                    }
                }

                if !any_connected {
                    prev_buttons = 0;
                    prev_lt = false;
                    prev_rt = false;
                    last_dir = (0, 0);
                    continue;
                }

                let pressed = btns & !prev_buttons;
                prev_buttons = btns;
                if lt_down && !prev_lt {
                    on_event(GamepadEvent::FastLeft);
                }
                if rt_down && !prev_rt {
                    on_event(GamepadEvent::FastRight);
                }
                prev_lt = lt_down;
                prev_rt = rt_down;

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
                if (pressed & XINPUT_GAMEPAD_RIGHT_THUMB.0) != 0 {
                    on_event(GamepadEvent::CycleSort);
                }

                // Directional input (D-Pad + Left Stick with repeat delay)
                let mut dx = 0i8;
                let mut dy = 0i8;
                if (btns & XINPUT_GAMEPAD_DPAD_LEFT.0) != 0 || best_lx < -DEADZONE {
                    dx = -1;
                } else if (btns & XINPUT_GAMEPAD_DPAD_RIGHT.0) != 0 || best_lx > DEADZONE {
                    dx = 1;
                }
                if (btns & XINPUT_GAMEPAD_DPAD_UP.0) != 0 || best_ly > DEADZONE {
                    dy = -1;
                } else if (btns & XINPUT_GAMEPAD_DPAD_DOWN.0) != 0 || best_ly < -DEADZONE {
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
