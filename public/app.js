const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const roomFromUrl = qs.get("room");
const isPhone = !!roomFromUrl;
$("phonePanel").classList.toggle("hidden", !isPhone);
$("viewerPanel").classList.toggle("hidden", isPhone);

let ws, pc, localStream, room, role;
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
function send(msg) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); }

function connect(roomId, asRole) {
  room = roomId; role = asRole;
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${scheme}//${location.host}`);
  ws.onopen = () => send({type:"join", room, role});
  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === "joined") {
      if (role === "viewer") $("viewerStatus").textContent = "Session ready. Waiting for phone…";
      else $("phoneStatus").textContent = "Connected. Waiting for a request from the laptop…";
    }
    if (m.type === "peer-joined" && role === "viewer") {
      $("viewerStatus").textContent = "Phone connected. Request screen or camera viewing.";
      $("requestScreenBtn").disabled = false;
      $("requestCameraBtn").disabled = false;
    }
    if (m.type === "request" && role === "phone") {
      $("phoneStatus").textContent = m.kind === "screen"
        ? "Laptop requested screen viewing. Tap Allow Screen to continue."
        : "Laptop requested camera viewing. Tap Allow Camera to continue.";
    }
    if (m.type === "offer" && role === "viewer") {
      await ensurePC();
      await pc.setRemoteDescription(m.description);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send({type:"answer", description:pc.localDescription});
      $("viewerStatus").textContent = "Connecting to shared media…";
    }
    if (m.type === "answer" && role === "phone" && pc) await pc.setRemoteDescription(m.description);
    if (m.type === "ice" && pc && m.candidate) {
      try { await pc.addIceCandidate(m.candidate); } catch(e) { console.warn(e); }
    }
    if (m.type === "hangup") {
      stopLocal(false);
      if (role === "viewer") {
        $("remoteVideo").srcObject = null;
        $("viewerStatus").textContent = "Viewing stopped from laptop.";
        $("stopViewerBtn").disabled = true;
      } else $("phoneStatus").textContent = "Sharing session ended by laptop.";
    }
    if (m.type === "peer-left") {
      stopLocal(false);
      if (role === "viewer") $("viewerStatus").textContent = "Phone disconnected.";
    }
  };
  ws.onclose = () => { if (role === "viewer") $("viewerStatus").textContent = "Connection closed."; };
}
async function ensurePC() {
  if (pc) return pc;
  pc = new RTCPeerConnection(rtcConfig);
  pc.onicecandidate = (e) => { if (e.candidate) send({type:"ice", candidate:e.candidate}); };
  pc.ontrack = (e) => {
    $("remoteVideo").srcObject = e.streams[0] || new MediaStream([e.track]);
    $("viewerStatus").textContent = "Live stream received.";
    $("stopViewerBtn").disabled = false;
  };
  pc.onconnectionstatechange = () => {
    if (pc && ["failed","disconnected","closed"].includes(pc.connectionState) && role === "viewer")
      $("viewerStatus").textContent = "Media connection interrupted. A TURN relay may be required.";
  };
  return pc;
}
$("createBtn")?.addEventListener("click", () => {
  const id = crypto.randomUUID().replaceAll("-","").slice(0,12);
  $("sessionInfo").classList.remove("hidden");
  $("phoneLink").value = `${location.origin}/?room=${id}`;
  $("createBtn").disabled = true;
  $("viewerStatus").textContent = "Starting session…";
  connect(id, "viewer");
});
$("copyBtn")?.addEventListener("click", async () => {
  await navigator.clipboard.writeText($("phoneLink").value);
  $("copyBtn").textContent = "Copied";
});
$("requestScreenBtn")?.addEventListener("click", () => {
  send({type:"request", kind:"screen"});
  $("viewerStatus").textContent = "Screen request sent. The phone user must approve it.";
});
$("requestCameraBtn")?.addEventListener("click", () => {
  send({type:"request", kind:"camera"});
  $("viewerStatus").textContent = "Camera request sent. The phone user must approve it.";
});
$("stopViewerBtn")?.addEventListener("click", () => {
  send({type:"hangup"});
  $("remoteVideo").srcObject = null;
  $("viewerStatus").textContent = "Viewing stopped.";
  $("stopViewerBtn").disabled = true;
});
async function startShare(kind) {
  try {
    if (!ws || ws.readyState !== 1) throw new Error("Session is not connected. Reopen the phone link.");
    if (kind === "screen") {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("This browser does not support screen sharing on this device.");
      localStream = await navigator.mediaDevices.getDisplayMedia({video:true, audio:false});
    } else {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is unavailable in this browser.");
      localStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}, audio:false});
    }
    await ensurePC();
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    send({type:"offer", description:pc.localDescription});
    $("phoneStatus").textContent = kind === "screen"
      ? "Screen sharing active. Android's system indicator remains visible."
      : "Camera sharing active. Android's camera indicator remains visible.";
    localStream.getTracks().forEach(t => t.addEventListener("ended", () => {
      stopLocal(true);
      $("phoneStatus").textContent = "Sharing ended.";
    }));
  } catch (err) { $("phoneStatus").textContent = err.message || "Sharing could not start."; }
}
function stopLocal(notify=true) {
  if (localStream) localStream.getTracks().forEach(t => t.stop());
  localStream = null;
  if (pc) { pc.close(); pc = null; }
  if (notify) send({type:"hangup"});
}
$("shareScreenBtn")?.addEventListener("click", () => startShare("screen"));
$("shareCameraBtn")?.addEventListener("click", () => startShare("camera"));
if (isPhone) connect(roomFromUrl, "phone");
