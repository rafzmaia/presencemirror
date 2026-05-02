const startCameraBtn = document.querySelector("#startCameraBtn");
const startRecordBtn = document.querySelector("#startRecordBtn");
const stopRecordBtn = document.querySelector("#stopRecordBtn");
const generateReportBtn = document.querySelector("#generateReportBtn");
const resetReportBtn = document.querySelector("#resetReportBtn");

const liveVideo = document.querySelector("#liveVideo");
const sideLiveVideo = document.querySelector("#sideLiveVideo");
const heroLiveVideo = document.querySelector("#heroLiveVideo");
const sidePreviewPlaceholder = document.querySelector("#sidePreviewPlaceholder");
const heroLivePlaceholder = document.querySelector("#heroLivePlaceholder");
const playbackVideo = document.querySelector("#playbackVideo");
const videoPlaceholder = document.querySelector("#videoPlaceholder");
const recordingBadge = document.querySelector("#recordingBadge");
const permissionStatus = document.querySelector("#permissionStatus");
const voiceMeter = document.querySelector("#voiceMeter");
const voiceEnergyLabel = document.querySelector("#voiceEnergyLabel");

const preparedRange = document.querySelector("#preparedRange");
const anxietyRange = document.querySelector("#anxietyRange");
const reviewForm = document.querySelector("#reviewForm");

const presenceScore = document.querySelector("#presenceScore");
const distressScore = document.querySelector("#distressScore");
const sadnessScore = document.querySelector("#sadnessScore");
const confusionScore = document.querySelector("#confusionScore");
const presenceSummary = document.querySelector("#presenceSummary");
const priorityList = document.querySelector("#priorityList");
const strengthList = document.querySelector("#strengthList");
const nextScript = document.querySelector("#nextScript");

let stream = null;
let recorder = null;
let recordedChunks = [];
let audioContext = null;
let analyser = null;
let meterAnimation = null;
let audioSamples = [];
let recordingStartedAt = null;

const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));

const setStatus = (message, isReady = false) => {
  if (!permissionStatus) return;
  permissionStatus.textContent = message;
  permissionStatus.classList.toggle("ready", isReady);
};

const getCheckedCues = () => {
  return Array.from(reviewForm?.querySelectorAll("input[type='checkbox']:checked") || []).map((item) => item.value);
};

const average = (items) => {
  if (!items.length) return 0;
  return items.reduce((sum, value) => sum + value, 0) / items.length;
};

const standardDeviation = (items) => {
  if (items.length < 2) return 0;
  const mean = average(items);
  const variance = average(items.map((value) => (value - mean) ** 2));
  return Math.sqrt(variance);
};

const getSupportedMimeType = () => {
  const types = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];

  return types.find((type) => window.MediaRecorder?.isTypeSupported?.(type)) || "";
};

const resetMeter = () => {
  if (voiceMeter) voiceMeter.style.width = "0%";
  if (voiceEnergyLabel) voiceEnergyLabel.textContent = "Quiet";
};

const setupAudioMeter = async () => {
  if (!stream || !window.AudioContext && !window.webkitAudioContext) return;

  if (meterAnimation) cancelAnimationFrame(meterAnimation);
  if (audioContext) await audioContext.close().catch(() => {});

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  audioContext = new AudioContextClass();

  // Safari sometimes starts AudioContext suspended until a button click fully resolves.
  if (audioContext.state === "suspended") {
    await audioContext.resume().catch(() => {});
  }

  const source = audioContext.createMediaStreamSource(stream);
  analyser = audioContext.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const data = new Uint8Array(analyser.fftSize);

  const updateMeter = () => {
    analyser.getByteTimeDomainData(data);

    let sumSquares = 0;
    for (const value of data) {
      const normalized = (value - 128) / 128;
      sumSquares += normalized * normalized;
    }

    const rms = Math.sqrt(sumSquares / data.length);
    const energy = clamp(rms * 320, 0, 100);

    if (voiceMeter) voiceMeter.style.width = `${energy}%`;
    if (voiceEnergyLabel) {
      if (energy < 8) {
        voiceEnergyLabel.textContent = "Quiet";
      } else if (energy < 35) {
        voiceEnergyLabel.textContent = "Controlled";
      } else if (energy < 70) {
        voiceEnergyLabel.textContent = "Strong";
      } else {
        voiceEnergyLabel.textContent = "Intense";
      }
    }

    if (recorder?.state === "recording") {
      audioSamples.push(energy);
    }

    meterAnimation = requestAnimationFrame(updateMeter);
  };

  updateMeter();
};

const startCamera = async () => {
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("This browser does not support camera access on this page.");
    }

    setStatus("Requesting camera access...");

    // Stop any previous stream before starting a new one.
    stream?.getTracks().forEach((track) => track.stop());

    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: "user",
      },
      audio: true,
    });

    const mirrorVideos = [liveVideo, sideLiveVideo, heroLiveVideo].filter(Boolean);

    mirrorVideos.forEach((video) => {
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.srcObject = stream;
      video.hidden = false;
    });

    playbackVideo.hidden = true;
    videoPlaceholder.hidden = true;
    if (sidePreviewPlaceholder) sidePreviewPlaceholder.hidden = true;
    if (heroLivePlaceholder) heroLivePlaceholder.hidden = true;

    // Safari needs an explicit play call after assigning srcObject.
    await Promise.all(
      mirrorVideos.map((video) =>
        video.play().catch((error) => {
          console.warn("Video play was blocked until user interaction:", error);
        })
      )
    );

    startRecordBtn.disabled = false;
    stopRecordBtn.disabled = true;
    startCameraBtn.textContent = "Camera enabled";
    setStatus("Camera ready", true);
    await setupAudioMeter();
  } catch (error) {
    console.error(error);
    setStatus("Camera blocked or unavailable");
    alert(
      "Camera or microphone access did not start. In Safari, click the camera icon in the address bar, allow Camera and Microphone, refresh, then try again. Chrome usually works best for this demo."
    );
  }
};

startCameraBtn?.addEventListener("click", startCamera);

startRecordBtn?.addEventListener("click", () => {
  if (!stream) {
    setStatus("Enable camera first");
    return;
  }

  if (!window.MediaRecorder) {
    alert("Recording is not supported in this browser. Try Google Chrome for the full demo.");
    return;
  }

  recordedChunks = [];
  audioSamples = [];
  recordingStartedAt = Date.now();

  const mimeType = getSupportedMimeType();
  const options = mimeType ? { mimeType } : undefined;
  recorder = new MediaRecorder(stream, options);

  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size > 0) recordedChunks.push(event.data);
  });

  recorder.addEventListener("stop", () => {
    const type = recordedChunks[0]?.type || mimeType || "video/webm";
    const blob = new Blob(recordedChunks, { type });
    const url = URL.createObjectURL(blob);

    playbackVideo.src = url;
    playbackVideo.hidden = false;
    liveVideo.hidden = true;
    recordingBadge.hidden = true;

    setStatus("Recording ready to review", true);
    generateReport();
  });

  recorder.start();
  recordingBadge.hidden = false;
  startRecordBtn.disabled = true;
  stopRecordBtn.disabled = false;
  startCameraBtn.disabled = true;
  setStatus("Recording in progress", true);
});

stopRecordBtn?.addEventListener("click", () => {
  if (recorder?.state === "recording") recorder.stop();

  stopRecordBtn.disabled = true;
  startRecordBtn.disabled = false;
  startCameraBtn.disabled = false;
  startCameraBtn.textContent = "Enable camera";
});

const buildMetrics = () => {
  const prepared = Number(preparedRange?.value || 60);
  const anxiety = Number(anxietyRange?.value || 45);
  const cues = getCheckedCues();
  const durationSeconds = recordingStartedAt ? Math.max(1, (Date.now() - recordingStartedAt) / 1000) : 60;

  const speakingSamples = audioSamples.filter((value) => value > 8);
  const silenceRatio = audioSamples.length ? 1 - speakingSamples.length / audioSamples.length : 0.25;
  const energyAverage = average(speakingSamples);
  const energyVariation = standardDeviation(speakingSamples);

  const shoulderCue = cues.includes("shoulders") ? 16 : 0;
  const closedCue = cues.includes("closed") ? 14 : 0;
  const gazeCue = cues.includes("gaze") ? 13 : 0;
  const fillerCue = cues.includes("filler") ? 15 : 0;
  const flatCue = cues.includes("flat") ? 16 : 0;
  const confusedCue = cues.includes("confused") ? 18 : 0;

  const pacePressure = energyVariation > 20 ? 10 : 0;
  const lowEnergyPenalty = energyAverage > 0 && energyAverage < 16 ? 12 : 0;
  const silencePenalty = silenceRatio > 0.42 ? 10 : 0;
  const shortRunPenalty = durationSeconds < 20 ? 10 : 0;

  const distress = clamp(anxiety * 0.45 + shoulderCue + closedCue + pacePressure + gazeCue * 0.6);
  const sadness = clamp(flatCue + lowEnergyPenalty + silencePenalty + Math.max(0, 40 - energyAverage) * 0.45 + (100 - prepared) * 0.1);
  const confusion = clamp(fillerCue + confusedCue + silencePenalty + shortRunPenalty + (100 - prepared) * 0.25);
  const presence = clamp(100 - distress * 0.32 - sadness * 0.24 - confusion * 0.28 + prepared * 0.18);

  return {
    prepared,
    anxiety,
    cues,
    durationSeconds,
    silenceRatio,
    energyAverage,
    energyVariation,
    distress,
    sadness,
    confusion,
    presence,
  };
};

const addItems = (list, items) => {
  if (!list) return;
  list.innerHTML = "";
  items.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    list.appendChild(li);
  });
};

const generateReport = () => {
  const metrics = buildMetrics();

  presenceScore.textContent = `${metrics.presence}%`;
  distressScore.textContent = `${metrics.distress}%`;
  sadnessScore.textContent = `${metrics.sadness}%`;
  confusionScore.textContent = `${metrics.confusion}%`;

  if (metrics.presence >= 78) {
    presenceSummary.textContent = "Strong presence. Your rehearsal reads controlled and prepared. Keep the same structure and avoid overcorrecting.";
  } else if (metrics.presence >= 58) {
    presenceSummary.textContent = "Solid foundation. A few visible cues may reduce authority, but the presentation is very fixable with one focused rerun.";
  } else {
    presenceSummary.textContent = "Needs a calmer delivery pass. Focus on body reset, slower opening pace, and clearer transitions before presenting.";
  }

  const priorities = [];
  const strengths = [];

  if (metrics.distress >= 55) {
    priorities.push("Lower visible tension: drop shoulders, unlock your hands, and take one slow exhale before every new section.");
  } else {
    strengths.push("Your tension signals are manageable. Keep using grounded posture and visible hands.");
  }

  if (metrics.sadness >= 50) {
    priorities.push("Increase vocal energy: emphasize action words, lift your chin slightly, and add a small smile during your opening and closing.");
  } else {
    strengths.push("Your energy does not strongly read as flat or low-confidence. Protect that by avoiding a downward gaze.");
  }

  if (metrics.confusion >= 50) {
    priorities.push("Clarify structure: use signposts like 'first,' 'next,' and 'the main takeaway' instead of restarting sentences.");
  } else {
    strengths.push("Your structure appears understandable. Keep transitions short and deliberate.");
  }

  if (metrics.energyVariation > 22) {
    priorities.push("Smooth your pace: nervous delivery often speeds up and drops suddenly. Try speaking 15% slower for the first 20 seconds.");
  }

  if (metrics.silenceRatio > 0.42) {
    priorities.push("Replace long hesitations with planned pauses. Pause, breathe, then continue with the next headline sentence.");
  }

  if (metrics.cues.includes("gaze")) {
    priorities.push("Use triangle eye contact: left side, center, right side. Hold one area for a full phrase.");
  }

  if (metrics.cues.includes("closed")) {
    priorities.push("Open your gestures. Keep hands visible at midline and use them to count or compare points.");
  }

  if (!priorities.length) {
    priorities.push("Do a second run with the same setup and focus on making the opening sentence feel effortless.");
  }

  if (!strengths.length) {
    strengths.push("You completed the run and reviewed it. That already beats the classic strategy of panicking five minutes before presenting.");
  }

  addItems(priorityList, priorities.slice(0, 5));
  addItems(strengthList, strengths.slice(0, 4));

  nextScript.textContent =
    "Next run: pause for 3 seconds, say your first sentence slowly, keep both feet grounded, use one open-hand gesture per key point, and end with one clean takeaway sentence.";
};

const resetReport = () => {
  presenceScore.textContent = "--";
  distressScore.textContent = "--";
  sadnessScore.textContent = "--";
  confusionScore.textContent = "--";
  presenceSummary.textContent = "Record a rehearsal to generate your presence score.";
  addItems(priorityList, ["Record your first practice run to get priorities."]);
  addItems(strengthList, ["Your strongest habits will appear here."]);
  nextScript.textContent = "Try a 60-second version: hook, main point, proof, closing sentence.";
  resetMeter();
};

generateReportBtn?.addEventListener("click", generateReport);
resetReportBtn?.addEventListener("click", resetReport);

window.addEventListener("beforeunload", () => {
  if (meterAnimation) cancelAnimationFrame(meterAnimation);
  if (audioContext) audioContext.close().catch(() => {});
  stream?.getTracks().forEach((track) => track.stop());
});
