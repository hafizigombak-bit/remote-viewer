const $ = (id) => document.getElementById(id);

const qs = new URLSearchParams(location.search);
const roomFromUrl = qs.get("room");
const isPhone = Boolean(roomFromUrl);

$("phonePanel").classList.toggle("hidden", !isPhone);
$("viewerPanel").classList.toggle("hidden", isPhone);

let ws = null;
let pc = null;
let room = null;
let role = null;

let localStreams = [];
let remoteStream = null;

let screenStarted = false;
let cameraStarted = false;

const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" }
  ]
};

// WebSocket connection
function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function connect(roomId, asRole) {
  room = roomId;
  role = asRole;

  const scheme =
    location.protocol === "https:" ? "wss:" : "ws:";

  ws = new WebSocket(${scheme}//${location.host});

  ws.onopen = () => {
    send({
      type: "join",
      room,
      role
    });
  };

  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);

    if (m.type === "joined") {
      if (role === "viewer") {
        $("viewerStatus").textContent =
          "Session ready. Waiting for phone...";
      } else {
        $("phoneStatus").textContent =
          "Ready. Allow screen sharing first.";

        $("shareScreenBtn").classList.remove("hidden");
        $("shareCameraBtn").classList.add("hidden");
      }
    }

    if (m.type === "peer-joined" && role === "viewer") {
      $("viewerStatus").textContent =
        "Phone connected. Waiting for permission...";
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

      $("viewerStatus").textContent =
        "Connecting to phone...";
    }

    if (m.type === "answer" && role === "phone" && pc) {
      await pc.setRemoteDescription(m.description);

      if (screenStarted && !cameraStarted) {
        $("phoneStatus").textContent =
          "Screen sharing active. Allow camera next.";

        $("shareCameraBtn").classList.remove("hidden");
      }
    }

    if (m.type === "ice" && pc && m.candidate) {
      try {
        await pc.addIceCandidate(m.candidate);
      } catch (err) {
        console.warn("ICE error:", err);
      }
    }

    if (m.type === "hangup") {
      stopLocal(false);

      if (role === "viewer") {
        $("remoteVideo").srcObject = null;
        $("viewerStatus").textContent = "Viewing stopped.";
        $("stopViewerBtn").disabled = true;
      } else {
        $("phoneStatus").textContent =
          "Sharing stopped by laptop.";
      }
    }

    if (m.type === "peer-left") {
      stopLocal(false);

      if (role === "viewer") {
        $("remoteVideo").srcObject = null;
        $("viewerStatus").textContent =
          "Phone disconnected.";
      }
    }
  };

  ws.onerror = () => {
    if (role === "viewer") {
      $("viewerStatus").textContent =
        "WebSocket connection error.";
    } else {
      $("phoneStatus").textContent =
        "Connection error. Please reload the page.";
    }
  };

  ws.onclose = () => {
    if (role === "viewer") {
      $("viewerStatus").textContent =
        "Connection closed.";
    }
  };
}

// WebRTC
async function ensurePC() {
  if (pc) return pc;

  pc = new RTCPeerConnection(rtcConfig);
  remoteStream = new MediaStream();

  pc.onicecandidate = (e) => {
    if (e.candidate) {
      send({
        type: "ice",
        candidate: e.candidate
      });
    }
  };

  pc.ontrack = (e) => {
    if (
      !remoteStream.getTracks().some(
        track => track.id === e.track.id
      )
    ) {
      remoteStream.addTrack(e.track);
    }

    $("remoteVideo").srcObject = remoteStream;
    $("remoteVideo").play().catch(() => {});

    $("viewerStatus").textContent =
      $("showBtn").disabled = false;
    $("stopViewerBtn").disabled = false;
  };

  pc.onconnectionstatechange = () => {
    if (!pc) return;

    if (pc.connectionState === "failed") {
      $("viewerStatus").textContent =
        "Media connection failed.";
    }
  };

  return pc;
}

async function sendOffer() {
  await ensurePC();

  if (pc.signalingState !== "stable") {
    throw new Error("WebRTC is still negotiating. Try again shortly.");
  }

  const offer = await pc.createOffer();

  await pc.setLocalDescription(offer);

  send({
    type: "offer",
    description: pc.localDescription
  });
}

// Create session on laptop
$("createBtn")?.addEventListener("click", () => {
  const id = (
    crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).substring(2) +
        Date.now().toString(36)
  ).replaceAll("-", "").slice(0, 12);

  $("sessionInfo").classList.remove("hidden");
  $("phoneLink").value =
    ${location.origin}/?room=${id};

  $("createBtn").disabled = true;

  $("viewerStatus").textContent =
    "Connecting to server...";

  connect(id, "viewer");
});

// Copy phone link
$("copyBtn")?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(
      $("phoneLink").value
    );

    $("copyBtn").textContent = "Copied";
  } catch (err) {
    $("phoneLink").select();
    document.execCommand("copy");
    $("copyBtn").textContent = "Copied";
  }
});

// Laptop video controls
$("showBtn")?.addEventListener("click", () => {
  $("remoteVideo").play().catch(() => {});
});

$("stopViewerBtn")?.addEventListener("click", () => {
  send({ type: "hangup" });

  stopLocal(false);

  $("remoteVideo").srcObject = null;

  $("viewerStatus").textContent =
    "Viewing stopped.";

  $("stopViewerBtn").disabled = true;
  $("showBtn").disabled = true;
});

// Phone: screen sharing
async function startShare(kind) {
  try {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error("Session is not connected.");
    }

    if (kind === "screen") {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error(
          "Screen sharing is not supported by this browser."
        );
      }

      $("phoneStatus").textContent =
        "Waiting for screen permission...";

      const stream =
        await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false
        });

      localStreams.push(stream);

      await ensurePC();

      stream.getTracks().forEach(track => {
        pc.addTrack(track, stream);

        track.onended = () => {
          stopLocal(true);
          $("phoneStatus").textContent =
            "Screen sharing stopped.";
        };
      });

      screenStarted = true;

      $("shareScreenBtn").classList.add("hidden");
      $("shareCameraBtn").classList.add("hidden");

      $("phoneStatus").textContent =
        "Screen approved. Connecting...";

      await sendOffer();
    }

    if (kind === "camera") {
      if (!screenStarted) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is unavailable.");
      }

      $("phoneStatus").textContent =
        "Waiting for camera permission...";

      const stream =
        await navigator.mediaDevices.getUserMedia({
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

      $("phoneStatus").textContent =
        "Screen and camera sharing active.";

      await sendOffer();
    }

  } catch (err) {
    console.error(err);

    $("phoneStatus").textContent =
      err.message || "Permission was not granted.";

    if (kind === "screen") {
      $("shareScreenBtn").classList.remove("hidden");
    }

    if (kind === "camera" && screenStarted) {
      $("shareCameraBtn").classList.remove("hidden");
    }
  }
}
// Stop local media
function stopLocal(notify = true) {
  localStreams.forEach(stream => {
    stream.getTracks().forEach(track => {
      track.stop();
    });
  });

  localStreams = [];

  if (pc) {
    pc.close();
    pc = null;
  }

  remoteStream = null;
  screenStarted = false;
  cameraStarted = false;

  if (notify) {
    send({ type: "hangup" });
  }
}

// Phone buttons
$("shareScreenBtn")?.addEventListener("click", () => {
  startShare("screen");
});

$("shareCameraBtn")?.addEventListener("click", () => {
  startShare("camera");
});

// Start phone session
if (isPhone) {
  connect(roomFromUrl, "phone");
}
      "Live stream received.";
