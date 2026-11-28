const $ = (id) => document.getElementById(id);

const qs = new URLSearchParams(location.search);
const roomFromUrl = qs.get("room");
const isPhone = !!roomFromUrl;

$("phonePanel").classList.toggle("hidden", !isPhone);
$("viewerPanel").classList.toggle("hidden", isPhone);

let ws, pc, room, role;
let localStreams = [];

let screenStarted = false;
let cameraStarted = false;

const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" }
  ]
};

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function connect(roomId, asRole) {
  room = roomId;
  role = asRole;

  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(${scheme}//${location.host});

  ws.onopen = () => send({
    type: "join",
    room,
    role
  });

  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);

    if (m.type === "joined") {
      if (role === "viewer") {
        $("viewerStatus").textContent = "Session ready. Waiting for phone...";
      } else {
        $("phoneStatus").textContent = "";
        $("shareScreenBtn").classList.remove("hidden");
        $("shareCameraBtn").classList.add("hidden");
      }
    }

    if (m.type === "peer-joined" && role === "viewer") {
      $("viewerStatus").textContent = "Phone connected.";
      $("requestScreenBtn").disabled = false;
      $("requestCameraBtn").disabled = false;
    }

    if (m.type === "offer" && role === "viewer") {
      await ensurePC();
      await pc.setRemoteDescription(m.description);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      send({
        type: "answer",
        description: pc.localDescription
      });

      $("viewerStatus").textContent = "Connecting to shared media...";
    }

    if (m.type === "answer" && role === "phone" && pc) {
      await pc.setRemoteDescription(m.description);
    }

    if (m.type === "ice" && pc && m.candidate) {
      try {
        await pc.addIceCandidate(m.candidate);
      } catch (e) {
        console.warn(e);
      }
    }

    if (m.type === "hangup") {
      stopLocal(false);

      if (role === "viewer") {
        $("remoteVideo").srcObject = null;
        $("viewerStatus").textContent = "Viewing stopped from laptop.";
        $("stopViewerBtn").disabled = true;
      }
    }

    if (m.type === "peer-left") {
      stopLocal(false);
      if (role === "viewer") {
        $("viewerStatus").textContent = "Phone disconnected.";
      }
    }
  };

  ws.onclose = () => {
    if (role === "viewer") {
      $("viewerStatus").textContent = "Connection closed.";
    }
  };
}

async function ensurePC() {
  if (pc) return pc;

  pc = new RTCPeerConnection(rtcConfig);

  pc.onicecandidate = (e) => {
    if (e.candidate) {
      send({
        type: "ice",
        candidate: e.candidate
      });
    }
  };

  pc.ontrack = (e) => {
    $("remoteVideo").srcObject =
      e.streams[0] || new MediaStream([e.track]);

    $("viewerStatus").textContent = "Live stream received.";
    $("stopViewerBtn").disabled = false;
  };

  pc.onconnectionstatechange = () => {
    if (
      pc &&
      ["failed", "disconnected", "closed"].includes(pc.connectionState) &&
      role === "viewer"
    ) {
      $("viewerStatus").textContent =
        "Media connection interrupted.";
    }
  };

  return pc;
}

$("createBtn")?.addEventListener("click", () => {
  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

  $("sessionInfo").classList.remove("hidden");
  $("phoneLink").value = ${location.origin}/?room=${id};

  $("createBtn").disabled = true;
  $("viewerStatus").textContent = "Starting session...";

  connect(id, "viewer");
});

$("copyBtn")?.addEventListener("click", async () => {
  await navigator.clipboard.writeText($("phoneLink").value);
  $("copyBtn").textContent = "Copied";
});

$("requestScreenBtn")?.addEventListener("click", () => {
  send({ type: "request", kind: "screen" });
  $("requestCameraBtn")?.addEventListener("click", () => {
  send({ type: "request", kind: "camera" });
});

$("stopViewerBtn")?.addEventListener("click", () => {
  send({ type: "hangup" });

  $("remoteVideo").srcObject = null;
  $("viewerStatus").textContent = "Viewing stopped.";
  $("stopViewerBtn").disabled = true;
});

async function sendOffer() {
  await ensurePC();

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  send({
    type: "offer",
    description: pc.localDescription
  });
}

async function startShare(kind) {
  try {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error("Session is not connected.");
    }

    if (kind === "screen") {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error("Screen sharing is not supported by this browser.");
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false
      });

      localStreams.push(stream);

      await ensurePC();

      stream.getTracks().forEach(track => {
        pc.addTrack(track, stream);
      });

      screenStarted = true;

      $("shareScreenBtn").classList.add("hidden");
      $("shareCameraBtn").classList.remove("hidden");

      await sendOffer();

    } else {
      if (!screenStarted) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is unavailable.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false
      });

      localStreams.push(stream);

      await ensurePC();

      stream.getTracks().forEach(track => {
        pc.addTrack(track, stream);
      });

      cameraStarted = true;

      $("shareCameraBtn").classList.add("hidden");

      await sendOffer();
    }

  } catch (err) {
    if (kind === "camera") {
      $("shareCameraBtn").classList.remove("hidden");
    }

    console.error(err);
  }
}

function stopLocal(notify = true) {
  localStreams.forEach(stream => {
    stream.getTracks().forEach(track => track.stop());
  });

  localStreams = [];

  if (pc) {
    pc.close();
    pc = null;
  }

  screenStarted = false;
  cameraStarted = false;

  if (notify) send({ type: "hangup" });
}

$("shareScreenBtn")?.addEventListener("click", () => {
  startShare("screen");
});

$("shareCameraBtn")?.addEventListener("click", () => {
  startShare("camera");
});

if (isPhone) {
  connect(roomFromUrl, "phone");
}
});
