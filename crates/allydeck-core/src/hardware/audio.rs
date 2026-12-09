#[cfg(windows)]
pub mod imp {
    use windows::core::GUID;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    fn with_endpoint<T, F: FnOnce(&IAudioEndpointVolume) -> windows::core::Result<T>>(
        f: F,
    ) -> Option<T> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .ok()?;
            let epv: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
            f(&epv).ok()
        }
    }

    pub fn get_volume() -> f32 {
        with_endpoint(|epv| unsafe {
            if epv.GetMute()?.as_bool() {
                return Ok(0.0);
            }
            epv.GetMasterVolumeLevelScalar()
        })
        .unwrap_or(0.75)
    }

    pub fn set_volume(level: f32) {
        let clamped = level.clamp(0.0, 1.0);
        let _ = with_endpoint(|epv| unsafe {
            let ctx = GUID::zeroed();
            epv.SetMasterVolumeLevelScalar(clamped, &ctx)?;
            epv.SetMute(clamped <= 0.005, &ctx)?;
            Ok(())
        });
    }
}

#[cfg(not(windows))]
pub mod imp {
    pub fn get_volume() -> f32 {
        0.75
    }
    pub fn set_volume(_level: f32) {}
}

pub use imp::{get_volume, set_volume};
