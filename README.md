# Remote View starter (Windows + Android browser)

This is a consent-based browser prototype. The phone user must deliberately tap **Share screen** or **Share camera** and approve the browser/Android prompt. The laptop page cannot silently activate the camera or screen capture. It does not record or remotely control the phone.

## Run locally on Windows 11

1. Install Node.js LTS on the laptop.
2. Extract this ZIP.
3. Open PowerShell in this folder.
4. Run `npm install`
5. Run `npm start`
6. Open `http://localhost:3000` on the laptop.

## Make it reachable from the phone over the internet

This starter needs to be deployed to a public host that supports Node.js and WebSockets, with HTTPS enabled. Do not use `localhost` as the phone link. On a deployed HTTPS site, the laptop creates a session and copies the phone link.

WebRTC uses a public STUN server for basic connectivity. Some mobile networks/NATs require a TURN relay; add your own TURN credentials to `rtcConfig` in `public/app.js` for reliable cross-network connections. Never expose a TURN secret in a public repository.

## Android limitations

- Camera sharing requires the phone user to grant camera permission.
- Screen sharing requires a separate Android/browser screen-capture confirmation and may not be supported by every Android browser/version.
- Android shows its own ongoing screen-sharing indicator/notification. This app does not hide it.
- The laptop can send a stop-viewing signal that ends the local media tracks. The phone owner can also stop sharing using Android's system controls.
- Laptop requests the media type; the phone user must tap Allow Screen or Allow Camera to initiate it because browsers require a direct user gesture. The laptop can stop the session. This prototype supports one active media source at a time and view-only playback; no remote control.

## Important

Use only with the phone owner's informed permission. A link alone cannot grant access to a device.
