use dioxus::prelude::document;

/// Synthesized Web Audio console UI chimes matching v2.1.0 soundEngine.ts
pub fn play_sound(enabled: bool, kind: &str) {
    if !enabled {
        return;
    }
    let script = match kind {
        "nav" => {
            "window.__adSfx = window.__adSfx || new (window.AudioContext||window.webkitAudioContext)();\
             if(window.__adSfx.state==='suspended')window.__adSfx.resume();\
             var c=window.__adSfx,o=c.createOscillator(),g=c.createGain();\
             o.type='sine';o.frequency.setValueAtTime(480,c.currentTime);o.frequency.exponentialRampToValueAtTime(320,c.currentTime+0.04);\
             g.gain.setValueAtTime(0.06,c.currentTime);g.gain.exponentialRampToValueAtTime(0.001,c.currentTime+0.04);\
             o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+0.045);"
        }
        "select" => {
            "window.__adSfx = window.__adSfx || new (window.AudioContext||window.webkitAudioContext)();\
             if(window.__adSfx.state==='suspended')window.__adSfx.resume();\
             var c=window.__adSfx,n=c.currentTime;\
             [523.25,659.25].forEach(function(f,i){var o=c.createOscillator(),g=c.createGain();\
             o.type='triangle';o.frequency.setValueAtTime(f,n+i*0.03);\
             g.gain.setValueAtTime(0.09,n+i*0.03);g.gain.exponentialRampToValueAtTime(0.001,n+i*0.03+0.12);\
             o.connect(g);g.connect(c.destination);o.start(n+i*0.03);o.stop(n+i*0.03+0.13);});"
        }
        "success" => {
            "window.__adSfx = window.__adSfx || new (window.AudioContext||window.webkitAudioContext)();\
             if(window.__adSfx.state==='suspended')window.__adSfx.resume();\
             var c=window.__adSfx,n=c.currentTime;\
             [523.25,659.25,783.99].forEach(function(f,i){var o=c.createOscillator(),g=c.createGain();\
             o.type='triangle';o.frequency.setValueAtTime(f,n+i*0.05);\
             g.gain.setValueAtTime(0.09,n+i*0.05);g.gain.exponentialRampToValueAtTime(0.001,n+i*0.05+0.15);\
             o.connect(g);g.connect(c.destination);o.start(n+i*0.05);o.stop(n+i*0.05+0.16);});"
        }
        "back" => {
            "window.__adSfx = window.__adSfx || new (window.AudioContext||window.webkitAudioContext)();\
             if(window.__adSfx.state==='suspended')window.__adSfx.resume();\
             var c=window.__adSfx,o=c.createOscillator(),g=c.createGain();\
             o.type='sine';o.frequency.setValueAtTime(392,c.currentTime);o.frequency.exponentialRampToValueAtTime(261.63,c.currentTime+0.08);\
             g.gain.setValueAtTime(0.075,c.currentTime);g.gain.exponentialRampToValueAtTime(0.001,c.currentTime+0.08);\
             o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+0.085);"
        }
        "launch" => {
            "window.__adSfx = window.__adSfx || new (window.AudioContext||window.webkitAudioContext)();\
             if(window.__adSfx.state==='suspended')window.__adSfx.resume();\
             var c=window.__adSfx,n=c.currentTime,o=c.createOscillator(),g=c.createGain();\
             o.type='sawtooth';o.frequency.setValueAtTime(140,n);o.frequency.exponentialRampToValueAtTime(560,n+0.25);\
             g.gain.setValueAtTime(0.01,n);g.gain.linearRampToValueAtTime(0.11,n+0.1);g.gain.exponentialRampToValueAtTime(0.001,n+0.3);\
             o.connect(g);g.connect(c.destination);o.start(n);o.stop(n+0.32);"
        }
        "drawer" => {
            "window.__adSfx = window.__adSfx || new (window.AudioContext||window.webkitAudioContext)();\
             if(window.__adSfx.state==='suspended')window.__adSfx.resume();\
             var c=window.__adSfx,n=c.currentTime,o=c.createOscillator(),g=c.createGain();\
             o.type='sine';o.frequency.setValueAtTime(300,n);o.frequency.exponentialRampToValueAtTime(600,n+0.08);\
             g.gain.setValueAtTime(0.06,n);g.gain.exponentialRampToValueAtTime(0.001,n+0.08);\
             o.connect(g);g.connect(c.destination);o.start(n);o.stop(n+0.085);"
        }
        _ => return,
    };
    let _ = document::eval(script);
}
