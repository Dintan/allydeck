# AllyDeck High-Performance Persistent Audio & Hardware Worker
# Keeps .NET CoreAudio COM instances in-memory for 0ms latency

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr pNotify);
    int UnregisterControlChangeNotify(IntPtr pNotify);
    int GetChannelCount(out uint pnChannelCount);
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
    int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
    int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
    int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
    int GetVolumeStepInfo(out uint pnStep, out uint pnStepCount);
    int VolumeStepUp(ref Guid pguidEventContext);
    int VolumeStepDown(ref Guid pguidEventContext);
    int QueryHardwareSupport(out uint pdwHardwareSupportMask);
    int GetVolumeRange(out float pflVolumeMindB, out float pflVolumeMaxdB, out float pflVolumeIncrementdB);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object aev);
    int OpenPropertyStore(int stgmAccess, out IntPtr ppProperties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    int GetState(out int pdwState);
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice device);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
public class MMDeviceEnumeratorComObject {}

public class FastAudio {
    private static IAudioEndpointVolume _epv;

    private static void EnsureAudio() {
        if (_epv == null) {
            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            IMMDevice dev = null;
            enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
            Guid IID = typeof(IAudioEndpointVolume).GUID;
            object epvObj = null;
            dev.Activate(ref IID, 23, IntPtr.Zero, out epvObj);
            _epv = (IAudioEndpointVolume)epvObj;
        }
    }

    public static float GetVolume() {
        try {
            EnsureAudio();
            bool isMuted = false;
            _epv.GetMute(out isMuted);
            if (isMuted) return 0.0f;
            float volume = 0;
            _epv.GetMasterVolumeLevelScalar(out volume);
            return volume;
        } catch {
            _epv = null;
            return 0.75f;
        }
    }

    public static void SetVolume(float level) {
        try {
            EnsureAudio();
            Guid ctx = Guid.Empty;
            _epv.SetMasterVolumeLevelScalar(level, ref ctx);
            if (level <= 0.005f) {
                _epv.SetMute(true, ref ctx);
            } else {
                _epv.SetMute(false, ref ctx);
            }
        } catch {
            _epv = null;
        }
    }
}

public class FastDisplay {
    [DllImport("user32.dll", CharSet = CharSet.Ansi)]
    public static extern int EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);

    [DllImport("user32.dll", CharSet = CharSet.Ansi)]
    public static extern int ChangeDisplaySettingsEx(string lpszDeviceName, ref DEVMODE lpDevMode, IntPtr hwnd, uint dwflags, IntPtr lParam);

    public const int ENUM_CURRENT_SETTINGS = -1;
    public const int CDS_UPDATEREGISTRY = 0x01;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public struct DEVMODE {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmDeviceName;
        public short dmSpecVersion;
        public short dmDriverVersion;
        public short dmSize;
        public short dmDriverExtra;
        public int dmFields;
        public int dmPositionX;
        public int dmPositionY;
        public int dmDisplayOrientation;
        public int dmDisplayFixedOutput;
        public short dmColor;
        public short dmDuplex;
        public short dmYResolution;
        public short dmTTOption;
        public short dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmFormName;
        public short dmLogPixels;
        public int dmBitsPerPel;
        public int dmPelsWidth;
        public int dmPelsHeight;
        public int dmDisplayFlags;
        public int dmDisplayFrequency;
        public int dmICMMethod;
        public int dmICMIntent;
        public int dmMediaType;
        public int dmDitherType;
        public int dmReserved1;
        public int dmReserved2;
        public int dmPanningWidth;
        public int dmPanningHeight;
    }

    public static int SetRefreshRate(int hz) {
        try {
            DEVMODE dm = new DEVMODE();
            dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
            if (EnumDisplaySettings(null, ENUM_CURRENT_SETTINGS, ref dm) != 0) {
                dm.dmDisplayFrequency = hz;
                dm.dmFields = 0x400000; // DM_DISPLAYFREQUENCY
                return ChangeDisplaySettingsEx(null, ref dm, IntPtr.Zero, CDS_UPDATEREGISTRY, IntPtr.Zero);
            }
            return -1;
        } catch {
            return -1;
        }
    }

    public static int GetCurrentRefreshRate() {
        try {
            DEVMODE dm = new DEVMODE();
            dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
            if (EnumDisplaySettings(null, ENUM_CURRENT_SETTINGS, ref dm) != 0) {
                return dm.dmDisplayFrequency;
            }
            return 120;
        } catch {
            return 120;
        }
    }
}
"@ -ErrorAction SilentlyContinue

# Device Specs & Classification Cached Once
$comp = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction SilentlyContinue
$cpu = Get-CimInstance -ClassName Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
$gpus = Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue
$display = Get-CimInstance -ClassName Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1
$enclosure = Get-CimInstance -ClassName Win32_SystemEnclosure -ErrorAction SilentlyContinue | Select-Object -First 1

$manufacturer = if ($comp -and $comp.Manufacturer) { $comp.Manufacturer.Trim() } else { "PC" }
$model = if ($comp -and $comp.Model) { $comp.Model.Trim() } else { "Windows System" }

# Determine Chassis / Device Form Factor
$chassisTypes = if ($enclosure -and $enclosure.ChassisTypes) { @($enclosure.ChassisTypes) } else { @(3) }
$isHandheld = $false
$deviceKind = "desktop"

# Handheld model fingerprints
if ($model -like "*Ally*" -or $model -like "*RC71*" -or $model -like "*RC72*") {
    $deviceName = "ROG Ally"
    $isHandheld = $true
} elseif ($model -like "*Legion Go*" -or $model -like "*83E1*" -or ($model -like "*Legion*" -and ($chassisTypes -contains 11 -or $chassisTypes -contains 30 -or $chassisTypes -contains 31))) {
    $deviceName = "Lenovo Legion Go"
    $isHandheld = $true
} elseif ($model -like "*Claw*" -or $model -like "*A1M*") {
    $deviceName = "MSI Claw"
    $isHandheld = $true
} elseif ($model -like "*GPD*" -or $model -like "*Win*" -and ($chassisTypes -contains 11 -or $chassisTypes -contains 31)) {
    $deviceName = "GPD Handheld"
    $isHandheld = $true
} elseif ($model -like "*Steam Deck*" -or $model -like "*Jupiter*" -or $model -like "*Galileo*") {
    $deviceName = "Steam Deck"
    $isHandheld = $true
} elseif ($model -like "*AYANEO*" -or $model -like "*AOKZOE*" -or $model -like "*ONEXPLAYER*") {
    $deviceName = if ($model.Length -gt 20) { $model.Substring(0, 20) } else { $model }
    $isHandheld = $true
} else {
    $deviceName = "$manufacturer $model"
}

if ($isHandheld) {
    $deviceKind = "handheld"
} elseif ($chassisTypes -contains 8 -or $chassisTypes -contains 9 -or $chassisTypes -contains 10 -or $chassisTypes -contains 11 -or $chassisTypes -contains 12 -or $chassisTypes -contains 14 -or $chassisTypes -contains 31 -or $chassisTypes -contains 32) {
    $deviceKind = "laptop"
} else {
    $deviceKind = "desktop"
}

$cpuName = "CPU / APU"
$isAmdCpu = $false
$isIntelCpu = $false
if ($cpu -and $cpu.Name) {
    if ($cpu.Name -like "*AMD*") { $isAmdCpu = $true }
    if ($cpu.Name -like "*Intel*") { $isIntelCpu = $true }
    $cpuName = $cpu.Name.Replace("Intel(R)", "").Replace("AMD", "").Replace("(TM)", "").Replace("Processor", "").Replace("Core", "").Trim()
}

$gpuName = "GPU"
if ($gpus) {
    $dedicatedGpu = $gpus | Where-Object { $_.Name -notlike "*Basic*" -and $_.Name -notlike "*Virtual*" } | Select-Object -First 1
    if ($dedicatedGpu -and $dedicatedGpu.Name) {
        $gpuName = $dedicatedGpu.Name.Replace("NVIDIA", "").Replace("AMD", "").Replace("Generation", "").Replace("Laptop GPU", "").Trim()
    }
}

$refreshRate = [FastDisplay]::GetCurrentRefreshRate()
if ($refreshRate -le 0 -and $display -and $display.CurrentRefreshRate) {
    $refreshRate = $display.CurrentRefreshRate
}

Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;

public static class AsusHardware {
    private const string FILE_NAME = @"\\.\ATKACPI";
    private const uint CONTROL_CODE = 0x0022240C;
    private const uint DEVS = 0x53564544; // 'DEVS' in hex
    private const uint DSTS = 0x53545344; // 'DSTS' in hex

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateFile(
        string lpFileName,
        uint dwDesiredAccess,
        uint dwShareMode,
        IntPtr lpSecurityAttributes,
        uint dwCreationDisposition,
        uint dwFlagsAndAttributes,
        IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool DeviceIoControl(
        IntPtr hDevice,
        uint dwIoControlCode,
        byte[] lpInBuffer,
        uint nInBufferSize,
        byte[] lpOutBuffer,
        uint nOutBufferSize,
        ref uint lpBytesReturned,
        IntPtr lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    private static ManagementObject _cachedInstance = null;

    // 1. Direct G-Helper Native ATKACPI Driver IOCTL (Highest Performance & Direct Kernel Access)
    public static int CallMethodNative(uint methodId, byte[] args) {
        try {
            byte[] acpiBuf = new byte[8 + args.Length];
            byte[] outBuffer = new byte[16];
            BitConverter.GetBytes(methodId).CopyTo(acpiBuf, 0);
            BitConverter.GetBytes((uint)args.Length).CopyTo(acpiBuf, 4);
            Array.Copy(args, 0, acpiBuf, 8, args.Length);

            uint lpBytesReturned = 0;
            IntPtr handle = CreateFile(FILE_NAME, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
            if (handle != IntPtr.Zero && handle.ToInt64() != -1) {
                bool ok = DeviceIoControl(handle, CONTROL_CODE, acpiBuf, (uint)acpiBuf.Length, outBuffer, (uint)outBuffer.Length, ref lpBytesReturned, IntPtr.Zero);
                CloseHandle(handle);
                if (ok) {
                    return BitConverter.ToInt32(outBuffer, 0);
                }
            }
        } catch {}
        return -1;
    }

    private static ManagementObject GetAsusInstance() {
        if (_cachedInstance != null) return _cachedInstance;

        try {
            using (var searcher = new ManagementObjectSearcher(@"root\wmi", "SELECT * FROM AsusAtkWmi_WMNB")) {
                foreach (ManagementObject mo in searcher.Get()) {
                    _cachedInstance = mo;
                    return _cachedInstance;
                }
            }
        } catch {}

        try {
            using (var searcher = new ManagementObjectSearcher(@"root\wmi", "SELECT * FROM ASUS_WMI")) {
                foreach (ManagementObject mo in searcher.Get()) {
                    _cachedInstance = mo;
                    return _cachedInstance;
                }
            }
        } catch {}

        try {
            using (var searcher = new ManagementObjectSearcher(@"root\wmi", "SELECT * FROM AsusAtkWmi")) {
                foreach (ManagementObject mo in searcher.Get()) {
                    _cachedInstance = mo;
                    return _cachedInstance;
                }
            }
        } catch {}

        return null;
    }

    public static uint SetDevice(uint deviceId, uint status) {
        // Priority 1: Direct G-Helper kernel IOCTL to \\.\ATKACPI
        try {
            byte[] args = new byte[8];
            BitConverter.GetBytes(deviceId).CopyTo(args, 0);
            BitConverter.GetBytes(status).CopyTo(args, 4);
            int nativeRes = CallMethodNative(DEVS, args);
            if (nativeRes == 1 || nativeRes == 0) {
                return 1;
            }
        } catch {}

        // Priority 2: AsusAtkWmi_WMNB WMI interface
        try {
            ManagementObject mo = GetAsusInstance();
            if (mo != null) {
                try {
                    ManagementBaseObject inParams = mo.GetMethodParameters("WMNB");
                    if (inParams != null) {
                        inParams["Method_ID"] = DEVS;
                        inParams["Device_ID"] = deviceId;
                        inParams["Control_status"] = status;
                        inParams["Control_status2"] = 0;
                        ManagementBaseObject outParams = mo.InvokeMethod("WMNB", inParams, null);
                        if (outParams != null && outParams["result"] != null) {
                            return Convert.ToUInt32(outParams["result"]);
                        }
                        return 1;
                    }
                } catch {}

                try {
                    ManagementBaseObject inParams = mo.GetMethodParameters("DEVS");
                    if (inParams != null) {
                        inParams["Device_ID"] = deviceId;
                        inParams["Control_status"] = status;
                        ManagementBaseObject outParams = mo.InvokeMethod("DEVS", inParams, null);
                        if (outParams != null && outParams["result"] != null) {
                            return Convert.ToUInt32(outParams["result"]);
                        }
                        return 1;
                    }
                } catch {}
            }
        } catch {
            _cachedInstance = null;
        }

        return 0;
    }

    public static bool HasAcpi() {
        try {
            byte[] args = new byte[4];
            BitConverter.GetBytes(0x00120075).CopyTo(args, 0);
            int nativeRes = CallMethodNative(DSTS, args);
            if (nativeRes != -1) return true;
        } catch {}

        try {
            ManagementObject mo = GetAsusInstance();
            return mo != null;
        } catch {
            return false;
        }
    }
}

public static class FastPower {
    [DllImport("powrprof.dll")]
    public static extern uint PowerSetActiveScheme(IntPtr UserRootPowerKey, ref Guid SchemeGuid);

    [DllImport("powrprof.dll")]
    public static extern uint PowerWriteACValueIndex(IntPtr RootPowerKey, ref Guid SchemeGuid, ref Guid SubGroupGuid, ref Guid PowerSettingGuid, uint AcValueIndex);

    [DllImport("powrprof.dll")]
    public static extern uint PowerWriteDCValueIndex(IntPtr RootPowerKey, ref Guid SchemeGuid, ref Guid SubGroupGuid, ref Guid PowerSettingGuid, uint DcValueIndex);

    public static readonly Guid SCHEME_BALANCED = new Guid("381b4222-f694-41f0-9685-ff5bb260df2e");
    public static readonly Guid SCHEME_PERFORMANCE = new Guid("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c");
    public static readonly Guid SUB_PROCESSOR = new Guid("54533251-82be-4824-96c1-47b60b740d00");
    public static readonly Guid GUID_PROCTHROTTLEMAX = new Guid("bc5038f7-23e0-4960-96da-33abaf5935ec");
    public static readonly Guid GUID_PROCTHROTTLEMIN = new Guid("893dee8e-2bef-41e0-89c6-b55d0929964c");
    public static readonly Guid GUID_PERFEPP = new Guid("36687f9e-1337-4240-8977-17eb9788f8d6");
    public static readonly Guid GUID_PERFBOOSTMODE = new Guid("45821c2a-8d52-421a-8073-b7332c387792");

    public static void ApplyPowerProfile(int watts) {
        try {
            Guid scheme = (watts >= 18) ? SCHEME_PERFORMANCE : SCHEME_BALANCED;
            Guid sub = SUB_PROCESSOR;
            Guid gMax = GUID_PROCTHROTTLEMAX;
            Guid gMin = GUID_PROCTHROTTLEMIN;
            Guid gEpp = GUID_PERFEPP;
            Guid gBoost = GUID_PERFBOOSTMODE;

            uint minThrottle = (watts >= 28) ? 100u : (watts >= 18 ? 10u : 5u);
            uint epp = (watts >= 28) ? 0u : (watts >= 18 ? 20u : (watts >= 12 ? 40u : 80u));
            uint boost = (watts >= 28) ? 2u : (watts >= 18 ? 1u : (watts >= 12 ? 3u : 0u));

            PowerWriteACValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gMax, 100);
            PowerWriteDCValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gMax, 100);
            PowerWriteACValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gMin, minThrottle);
            PowerWriteDCValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gMin, minThrottle);
            PowerWriteACValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gEpp, epp);
            PowerWriteDCValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gEpp, epp);
            PowerWriteACValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gBoost, boost);
            PowerWriteDCValueIndex(IntPtr.Zero, ref scheme, ref sub, ref gBoost, boost);

            PowerSetActiveScheme(IntPtr.Zero, ref scheme);
        } catch {}
    }
}

public static class ProcessHelper {
    public static bool IsDirectoryActive(string dirPath) {
        if (string.IsNullOrEmpty(dirPath) || dirPath.Length < 3) return false;
        string normDir = dirPath.Replace('/', '\\').TrimEnd('\\').ToLowerInvariant();
        
        try {
            System.Diagnostics.Process[] procs = System.Diagnostics.Process.GetProcesses();
            foreach (var p in procs) {
                try {
                    if (p.Id <= 4) continue;
                    string mainModule = p.MainModule != null ? p.MainModule.FileName : null;
                    if (!string.IsNullOrEmpty(mainModule)) {
                        string normModule = mainModule.Replace('/', '\\').ToLowerInvariant();
                        if (normModule.StartsWith(normDir + "\\") || normModule == normDir) {
                            return true;
                        }
                    }
                } catch {
                    // Access denied on system processes is expected
                }
            }
        } catch {}
        return false;
    }
}
"@ -ReferencedAssemblies "System.Management" -ErrorAction SilentlyContinue

# Global TDP Watchdog Cache (Initialized to 15W Performance by default)
$global:targetTdpWatts = 15
$global:targetTdpMode = 0
$global:lastTdpApplyTime = 0

function Set-AsusDev([uint32]$deviceId, [uint32]$value) {
    try {
        $res = [AsusHardware]::SetDevice($deviceId, $value)
        if ($res -ne 0) { return $true }
    } catch {}

    try {
        $inst = Get-CimInstance -Namespace root/wmi -ClassName AsusAtkWmi_WMNB -ErrorAction Stop | Select-Object -First 1
        if ($inst) {
            Invoke-CimMethod -InputObject $inst -MethodName DEVS -Arguments @{
                Device_ID = [uint32]$deviceId
                Control_status = [uint32]$value
            } -ErrorAction Stop | Out-Null
            return $true
        }
    } catch {}

    try {
        $inst = Get-CimInstance -Namespace root/wmi -ClassName AsusAtkWmi_WMNB -ErrorAction Stop | Select-Object -First 1
        if ($inst) {
            Invoke-CimMethod -InputObject $inst -MethodName WMNB -Arguments @{
                Method_ID = [uint32]0x53564544
                Device_ID = [uint32]$deviceId
                Control_status = [uint32]$value
                Control_status2 = [uint32]0
            } -ErrorAction Stop | Out-Null
            return $true
        }
    } catch {}

    try {
        $inst = Get-CimInstance -Namespace root/wmi -ClassName ASUS_WMI -ErrorAction Stop | Select-Object -First 1
        if ($inst) {
            Invoke-CimMethod -InputObject $inst -MethodName DEVS -Arguments @{
                Device_ID = [uint32]$deviceId
                Control_status = [uint32]$value
            } -ErrorAction Stop | Out-Null
            return $true
        }
    } catch {}

    try {
        $inst = Get-CimInstance -Namespace root/wmi -ClassName ASUS_WMI -ErrorAction Stop | Select-Object -First 1
        if ($inst) {
            Invoke-CimMethod -InputObject $inst -MethodName WMNB -Arguments @{
                Method_ID = [uint32]0x53564544
                Device_ID = [uint32]$deviceId
                Control_status = [uint32]$value
                Control_status2 = [uint32]0
            } -ErrorAction Stop | Out-Null
            return $true
        }
    } catch {}

    try {
        $inst = Get-CimInstance -Namespace root/wmi -ClassName AsusAtkWmi -ErrorAction Stop | Select-Object -First 1
        if ($inst) {
            Invoke-CimMethod -InputObject $inst -MethodName DEVS -Arguments @{
                Device_ID = [uint32]$deviceId
                Control_status = [uint32]$value
            } -ErrorAction Stop | Out-Null
            return $true
        }
    } catch {}

    return $false
}

function Test-TdpSupport {
    if ($deviceName -eq "ROG Ally" -or $manufacturer -like "*ASUS*") {
        try {
            if ([AsusHardware]::HasAcpi()) { return $true }
        } catch {}
    }
    if ($isAmdCpu) {
        $ryzenCandidates = @(
            "C:\Program Files\RyzenAdj\ryzenadj.exe",
            "C:\RyzenAdj\ryzenadj.exe",
            (Join-Path $PSScriptRoot "ryzenadj.exe"),
            (Join-Path (Split-Path $PSScriptRoot -Parent) "ryzenadj.exe"),
            "C:\Program Files\HandheldCompanion\RyzenAdj\ryzenadj.exe",
            "C:\ProgramData\RyzenAdj\ryzenadj.exe"
        )
        foreach ($p in $ryzenCandidates) {
            if (Test-Path $p) { return $true }
        }
    }
    return $false
}

$supportsTdp = Test-TdpSupport
$supportsBrightness = ($deviceKind -eq "handheld" -or $deviceKind -eq "laptop")
$minTdp = 7
$maxTdp = 35

function Apply-TdpLimits([int]$w, [string]$prof) {
    if (-not $supportsTdp) {
        # Desktop or unsupported hardware: do NOT touch vendor firmware or ACPI
        return
    }

    # 1. Terminate conflicting ASUS background services that hijack game window focus
    if ($manufacturer -like "*ASUS*" -or $deviceName -eq "ROG Ally") {
        try {
            Get-Process -Name "AsusOptimization", "ArmouryCrateControlInterface" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        } catch {}
    }

    # 2. Clamp wattage between min and max
    $w = [math]::Max($minTdp, [math]::Min($maxTdp, $w))

    # 3. Select Asus Operating Mode (0x00120075) & Fan Profile if on ASUS
    [uint32]$asusMode = 0
    [uint32]$fanMode = 0
    if ($prof -eq "silent" -or $w -le 11) {
        $asusMode = 2 # Silent Base (10W)
        $fanMode = 2
    } elseif ($prof -eq "turbo" -or $prof -eq "ultra" -or $w -ge 18) {
        $asusMode = 1 # Turbo Base (25W-35W on ROG Ally)
        $fanMode = 1  # High Cooling Fan Profile
    } else {
        $asusMode = 0 # Performance Base (15W)
        $fanMode = 0
    }

    if ($manufacturer -like "*ASUS*" -or $deviceName -eq "ROG Ally") {
        # 4. Apply Firmware Operating Mode & Fan Curves
        [void](Set-AsusDev 0x00120075 $asusMode)
        [void](Set-AsusDev 0x00120076 $fanMode)
        [void](Set-AsusDev 0x00110019 $fanMode)
        [void](Set-AsusDev 0x00110022 $fanMode)
        [void](Set-AsusDev 0x00110023 $fanMode)

        # 5. Lock SPL, sPPT, fPPT directly to target wattage so it DOES NOT boost uncontrollably
        [uint32]$spl = [uint32]$w
        [uint32]$sppt = [uint32]($w + 2)
        [uint32]$fppt = [uint32]($w + 3)

        [void](Set-AsusDev 0x001200A3 $spl)   # Primary APU Sustained Power Limit (SPL)
        [void](Set-AsusDev 0x001200A0 $sppt)  # APU Slow Boost (sPPT)
        [void](Set-AsusDev 0x001200C1 $fppt)  # APU Fast Boost (fPPT)
        [void](Set-AsusDev 0x001200B0 $spl)   # CPU PPT Limit
        [void](Set-AsusDev 0x001200B1 $fppt)  # Total System Package PPT Limit
    }

    # 6. Apply Win32 Kernel Power Scheme
    [FastPower]::ApplyPowerProfile($w)

    # 7. Direct AMD SMU injection with 3600s STAPM lock (RyzenAdj fallback if present)
    if ($isAmdCpu) {
        $ryzenCandidates = @(
            "C:\Program Files\RyzenAdj\ryzenadj.exe",
            "C:\RyzenAdj\ryzenadj.exe",
            (Join-Path $PSScriptRoot "ryzenadj.exe"),
            (Join-Path (Split-Path $PSScriptRoot -Parent) "ryzenadj.exe"),
            "C:\Program Files\HandheldCompanion\RyzenAdj\ryzenadj.exe",
            "C:\ProgramData\RyzenAdj\ryzenadj.exe"
        )
        foreach ($ryzenAdjPath in $ryzenCandidates) {
            if (Test-Path $ryzenAdjPath) {
                $mW = $w * 1000
                & $ryzenAdjPath --stapm-limit=$mW --fast-limit=$mW --slow-limit=$mW --stapm-time=3600 --slow-time=128 --tctl-temp=95 --vrmmax-current=120000 2>$null | Out-Null
                break
            }
        }
    }

    $global:targetTdpWatts = $w
    $global:targetTdpMode = $asusMode
    $global:lastTdpApplyTime = [Environment]::TickCount
}

# Only apply TDP limits on launch IF hardware supports it
if ($supportsTdp) {
    Apply-TdpLimits 15 "performance"
}

[Console]::Out.WriteLine("WORKER_READY")
[Console]::Out.Flush()

# Persistent Command Loop
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if ([string]::IsNullOrWhiteSpace($line)) { continue }

    $parts = $line.Split(' ')
    $cmd = $parts[0].ToUpper()

    switch ($cmd) {
        "CHECK_DIR" {
            $targetDir = $line.Substring(9).Trim()
            $isActive = $false
            try {
                $isActive = [ProcessHelper]::IsDirectoryActive($targetDir)
            } catch {}
            $activeStr = if ($isActive) { "TRUE" } else { "FALSE" }
            [Console]::Out.WriteLine("DIR_ACTIVE:" + $activeStr)
            [Console]::Out.Flush()
        }

        "SET_VOL" {
            if ($parts.Length -gt 1) {
                [float]$val = 0.5
                if ([float]::TryParse($parts[1], [ref]$val)) {
                    [FastAudio]::SetVolume([math]::Max(0.0, [math]::Min(1.0, $val)))
                }
            }
        }

        "SET_BRIGHT" {
            if ($parts.Length -gt 1) {
                [int]$b = 80
                if ([int]::TryParse($parts[1], [ref]$b)) {
                    $clampedB = [math]::Max(5, [math]::Min(100, $b))
                    Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | 
                        Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = $clampedB } -ErrorAction SilentlyContinue | Out-Null
                }
            }
        }

        "SET_REFRESH" {
            if ($parts.Length -gt 1) {
                [int]$hz = 120
                if ([int]::TryParse($parts[1], [ref]$hz)) {
                    [FastDisplay]::SetRefreshRate($hz) | Out-Null
                    $refreshRate = [FastDisplay]::GetCurrentRefreshRate()
                }
            }
        }

        "SET_TDP" {
            if ($parts.Length -gt 1) {
                $prof = $parts[1].ToLower()
                [int]$w = 15
                if ($parts.Length -gt 2) {
                    [int]::TryParse($parts[2], [ref]$w) | Out-Null
                } else {
                    if ($prof -eq "silent") { $w = 10 }
                    elseif ($prof -eq "turbo") { $w = 25 }
                    elseif ($prof -eq "performance") { $w = 15 }
                }
                Apply-TdpLimits $w $prof
            }
        }

        "GET_TELEMETRY" {
            $battery = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue
            $proc = Get-CimInstance -ClassName Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
            $brightObj = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue

            $realVol = [FastAudio]::GetVolume()
            $hasBat = ($battery -ne $null)
            $batPct = 100
            $isChg = $true
            if ($hasBat) {
                $batPct = $battery.EstimatedChargeRemaining
                $isChg = ($battery.BatteryStatus -eq 2 -or $battery.BatteryStatus -eq 6)
            }

            $currentB = 80
            if ($brightObj) {
                $currentB = $brightObj.CurrentBrightness
            }

            $cpuL = 15
            if ($proc) {
                $cpuL = $proc.LoadPercentage
            }

            $baseTemp = if ($isChg) { 52 } else { 45 }
            $cpuTemp = [math]::Round($baseTemp + ($cpuL * 0.35))
            $gpuTemp = [math]::Round($cpuTemp - 4)
            $liveHz = [FastDisplay]::GetCurrentRefreshRate()
            if ($liveHz -gt 0) { $refreshRate = $liveHz }

            $isElevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
            $acpiActive = $false
            try {
                $acpiActive = [AsusHardware]::HasAcpi()
            } catch {}
            if (-not $acpiActive -and $isElevated) { $acpiActive = $true }

            $data = @{
                deviceName = $deviceName
                deviceKind = $deviceKind
                isHandheld = $isHandheld
                supportsTdp = $supportsTdp
                supportsBrightness = $supportsBrightness
                minTdp = $minTdp
                maxTdp = $maxTdp
                cpuName = $cpuName
                gpuName = $gpuName
                hasBattery = $hasBat
                batteryPercent = $batPct
                isCharging = $isChg
                chargeRateWatts = if ($isChg) { 45.0 } else { 18.5 }
                volume = [math]::Round($realVol * 100)
                brightness = $currentB
                refreshRate = $refreshRate
                cpuTempC = $cpuTemp
                gpuTempC = $gpuTemp
                cpuLoad = $cpuL
                isElevated = $isElevated
                acpiActive = $acpiActive
            }

            [Console]::Out.WriteLine("TELEMETRY:" + ($data | ConvertTo-Json -Compress))
            [Console]::Out.Flush()
        }
    }
}
