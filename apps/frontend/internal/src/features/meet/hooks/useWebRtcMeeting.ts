import { useEffect, useRef, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import {
  realTimeService,
  meetService,
  safeAsync,
  ActiveRoomPeerSnapshot,
  ParticipantMediaStatePayload,
  RoomJoinedSnapshot,
} from '@edge/api';
import { createBrowserAudioContext, isScreenShareSupported, isWebMediaSupported } from '../utils/webDomHelpers';
import {
  enqueuePeerTask,
  isDeterministicPolitePeer,
  needsExplicitRollback,
  shouldIgnoreIncomingOffer,
  shouldReacquireMediaForDeviceChange,
} from '../utils/webrtcNegotiationHelpers';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function isIceCandidateInit(obj: unknown): obj is RTCIceCandidateInit {
  return typeof obj === 'object' && obj !== null && 'candidate' in obj;
}

function getPeerSignalingState(pc: RTCPeerConnection): RTCSignalingState {
  return pc.signalingState;
}

function isRetryableHardwareError(err: unknown): boolean {
  if (!(err instanceof DOMException)) return false;
  return err.name === 'NotReadableError' || err.name === 'AbortError' || err.name === 'TrackStartError';
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function bindSenderStreams(sender: RTCRtpSender, stream: MediaStream | null): void {
  if (stream === null) return;
  if ('setStreams' in sender && typeof sender.setStreams === 'function') {
    try {
      sender.setStreams(stream);
    } catch {
      // Ignore unsupported setStreams in older engines
    }
  }
}

function computeTrackSignature(tracks: MediaStreamTrack[]): string {
  return tracks
    .map((t) => `${t.id}:${t.kind}:${t.readyState}:${t.muted ? '1' : '0'}`)
    .sort()
    .join('|');
}

export interface PeerLiveMediaState {
  connectionId: string;
  userId: string;
  isMicMuted: boolean;
  isVideoMuted: boolean;
  isScreenSharing: boolean;
  screenStreamId: string | null;
}

export interface UseWebRtcMeetingOptions {
  meetingCode?: string;
  currentUserId?: string;
  isHostOrAdmin?: boolean;
  isSpotlightedSelf?: boolean;
  isMicMuted: boolean;
  isVideoMuted: boolean;
  selectedMicId?: string;
  selectedCameraId?: string;
  onRoomSnapshot?: (snapshot: RoomJoinedSnapshot) => void;
  onPeerJoined?: (peer: ActiveRoomPeerSnapshot) => void;
  onPeerLeft?: (userId: string) => void;
}

export function useWebRtcMeeting({
  meetingCode,
  currentUserId,
  isHostOrAdmin = false,
  isSpotlightedSelf = false,
  isMicMuted,
  isVideoMuted,
  selectedMicId,
  selectedCameraId,
  onRoomSnapshot,
  onPeerJoined,
  onPeerLeft,
}: UseWebRtcMeetingOptions) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<Record<string, MediaStream>>({});
  const [peerMediaStates, setPeerMediaStates] = useState<Record<string, PeerLiveMediaState>>({});
  const [connectedUserIds, setConnectedUserIds] = useState<string[]>([]);
  const [speakingUserIds, setSpeakingUserIds] = useState<string[]>([]);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isScreenSharingActive, setIsScreenSharingActive] = useState<boolean>(false);
  const [isLargeRoomEconomyMode, setIsLargeRoomEconomyMode] = useState<boolean>(false);

  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const iceServersReadyPromiseRef = useRef<Promise<void>>(Promise.resolve());
  const selfConnectionIdRef = useRef<string>('');
  const peerConnections = useRef<Map<string, RTCPeerConnection>>(new Map());
  const peerSignalQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const connectionToUserRef = useRef<Map<string, string>>(new Map());
  const pendingIceCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const suppressNegotiationNeededRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferRef = useRef<Map<string, boolean>>(new Map());
  const isSettingRemoteAnswerPendingRef = useRef<Map<string, boolean>>(new Map());
  const pendingNegotiationRef = useRef<Map<string, boolean>>(new Map());
  const disconnectTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraSenderMapRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const audioSenderMapRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const screenSendersMapRef = useRef<Map<string, RTCRtpSender[]>>(new Map());
  const peerReceivedStreamsRef = useRef<Map<string, Map<string, MediaStream>>>(new Map());
  const emittedCameraStreamsRef = useRef<Map<string, { signature: string; stream: MediaStream }>>(new Map());
  const emittedScreenStreamsRef = useRef<Map<string, { signature: string; stream: MediaStream }>>(new Map());
  const peerMediaStatesRef = useRef<Record<string, PeerLiveMediaState>>({});

  const isMicMutedRef = useRef<boolean>(isMicMuted);
  const isVideoMutedRef = useRef<boolean>(isVideoMuted);
  const isScreenSharingRef = useRef<boolean>(false);
  const currentUserIdRef = useRef<string | undefined>(currentUserId);
  const onRoomSnapshotRef = useRef(onRoomSnapshot);
  const onPeerJoinedRef = useRef(onPeerJoined);
  const onPeerLeftRef = useRef(onPeerLeft);

  currentUserIdRef.current = currentUserId;
  onRoomSnapshotRef.current = onRoomSnapshot;
  onPeerJoinedRef.current = onPeerJoined;
  onPeerLeftRef.current = onPeerLeft;

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    screenStreamRef.current = screenStream;
  }, [screenStream]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    isVideoMutedRef.current = isVideoMuted;
  }, [isVideoMuted]);

  useEffect(() => {
    isScreenSharingRef.current = isScreenSharingActive;
  }, [isScreenSharingActive]);

  useEffect(() => {
    peerMediaStatesRef.current = peerMediaStates;
  }, [peerMediaStates]);

  // Fetch backend-configured STUN/TURN ICE servers and expose readiness promise (bounded to 2s)
  useEffect(() => {
    if (!meetingCode || !isWebMediaSupported()) {
      iceServersReadyPromiseRef.current = Promise.resolve();
      return;
    }

    let active = true;
    const fetchPromise = (async () => {
      const [servers] = await safeAsync(meetService.getIceServers());
      if (active && servers !== null && servers.length > 0) {
        iceServersRef.current = servers;
      }
    })();

    iceServersReadyPromiseRef.current = Promise.race([fetchPromise, delayMs(2000)]);

    return () => {
      active = false;
    };
  }, [meetingCode]);

  // Reconcile remote camera streams vs remote screen-share streams for all peers.
  // Always emits a fresh MediaStream instance whenever a peer's track set or muted state changes
  // (never mutates a rendered MediaStream in place), while keeping stable references for unchanged peers.
  const rebuildRemoteStreamMaps = useCallback(() => {
    const nextCameraMap: Record<string, MediaStream> = {};
    const nextScreenMap: Record<string, MediaStream> = {};
    const mediaStates = peerMediaStatesRef.current;
    const activeConnIds = new Set<string>();

    peerReceivedStreamsRef.current.forEach((streamsMap, connId) => {
      activeConnIds.add(connId);
      const userId = connectionToUserRef.current.get(connId);
      const stateKey = userId && mediaStates[userId] ? userId : connId;
      const peerState = mediaStates[stateKey];
      const expectedScreenStreamId =
        peerState && peerState.isScreenSharing && peerState.screenStreamId
          ? peerState.screenStreamId
          : null;

      const streamEntries = Array.from(streamsMap.values()).filter((s) =>
        s.getTracks().some((t) => t.readyState !== 'ended')
      );

      let chosenScreen: MediaStream | null = null;
      let chosenCamera: MediaStream | null = null;

      if (expectedScreenStreamId !== null) {
        chosenScreen = streamsMap.get(expectedScreenStreamId) ?? null;
      }

      const candidates = streamEntries.filter((s) => chosenScreen === null || s.id !== chosenScreen.id);
      const videoCandidates = candidates.filter((s) =>
        s.getVideoTracks().some((t) => t.readyState !== 'ended')
      );

      if (videoCandidates.length > 0) {
        chosenCamera = videoCandidates[0] ?? null;
        if (videoCandidates.length > 1 && chosenScreen === null && peerState?.isScreenSharing) {
          chosenScreen = videoCandidates[1] ?? null;
        }
      } else if (candidates.length > 0) {
        chosenCamera = candidates[0] ?? null;
      }

      if (chosenCamera !== null) {
        const composedTracks: MediaStreamTrack[] = [];
        const seenTrackIds = new Set<string>();

        chosenCamera.getTracks().forEach((t) => {
          if (t.readyState !== 'ended' && !seenTrackIds.has(t.id)) {
            seenTrackIds.add(t.id);
            composedTracks.push(t);
          }
        });

        // Include any separate live audio track from fallback/other candidate streams
        const hasAudio = composedTracks.some((t) => t.kind === 'audio');
        if (!hasAudio) {
          for (const s of candidates) {
            if (s.id === chosenCamera.id) continue;
            const liveAudio = s.getAudioTracks().find((t) => t.readyState !== 'ended');
            if (liveAudio && !seenTrackIds.has(liveAudio.id)) {
              seenTrackIds.add(liveAudio.id);
              composedTracks.push(liveAudio);
              break;
            }
          }
        }

        if (composedTracks.length > 0) {
          const signature = computeTrackSignature(composedTracks);
          const cached = emittedCameraStreamsRef.current.get(connId);
          let emittedStream: MediaStream;
          if (cached !== undefined && cached.signature === signature) {
            emittedStream = cached.stream;
          } else {
            emittedStream = new MediaStream(composedTracks);
            emittedCameraStreamsRef.current.set(connId, { signature, stream: emittedStream });
          }

          nextCameraMap[connId] = emittedStream;
          if (userId) nextCameraMap[userId] = emittedStream;
        }
      } else {
        emittedCameraStreamsRef.current.delete(connId);
      }

      if (chosenScreen !== null) {
        const screenTracks = chosenScreen.getTracks().filter((t) => t.readyState !== 'ended');
        if (screenTracks.length > 0) {
          const signature = computeTrackSignature(screenTracks);
          const cached = emittedScreenStreamsRef.current.get(connId);
          let emittedScreen: MediaStream;
          if (cached !== undefined && cached.signature === signature) {
            emittedScreen = cached.stream;
          } else {
            emittedScreen = new MediaStream(screenTracks);
            emittedScreenStreamsRef.current.set(connId, { signature, stream: emittedScreen });
          }

          nextScreenMap[connId] = emittedScreen;
          if (userId) nextScreenMap[userId] = emittedScreen;
        }
      } else {
        emittedScreenStreamsRef.current.delete(connId);
      }
    });

    Array.from(emittedCameraStreamsRef.current.keys()).forEach((cid) => {
      if (!activeConnIds.has(cid)) emittedCameraStreamsRef.current.delete(cid);
    });
    Array.from(emittedScreenStreamsRef.current.keys()).forEach((cid) => {
      if (!activeConnIds.has(cid)) emittedScreenStreamsRef.current.delete(cid);
    });

    setRemoteStreams(nextCameraMap);
    setRemoteScreenStreams(nextScreenMap);
  }, []);

  // 1. Hardware Camera & Microphone Capture (supports hot-swapping selected device IDs without self-locking)
  useEffect(() => {
    if (!isWebMediaSupported()) {
      return;
    }

    // Release hardware immediately when leaving a meeting
    if (!meetingCode) {
      if (localStreamRef.current !== null) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      setLocalStream(null);
      setMediaError(null);
      return;
    }

    // Skip redundant getUserMedia when selectedMicId/selectedCameraId auto-populates with the already-active device
    const existingStream = localStreamRef.current;
    const existingAudioTrack =
      existingStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;
    const existingVideoTrack =
      existingStream?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;

    const audioNeedsReacquire = shouldReacquireMediaForDeviceChange({
      currentTrackDeviceId: existingAudioTrack?.getSettings().deviceId ?? null,
      requestedDeviceId: selectedMicId,
      hasActiveTrack: existingAudioTrack !== null,
    });
    const videoNeedsReacquire = shouldReacquireMediaForDeviceChange({
      currentTrackDeviceId: existingVideoTrack?.getSettings().deviceId ?? null,
      requestedDeviceId: selectedCameraId,
      hasActiveTrack: existingVideoTrack !== null,
    });

    if (!audioNeedsReacquire && !videoNeedsReacquire) {
      return;
    }

    let isCancelled = false;

    const acquireWithSingleRetry = async (
      constraints: MediaStreamConstraints
    ): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch (firstErr) {
        if (!isRetryableHardwareError(firstErr) || isCancelled) {
          throw firstErr;
        }
        // Windows camera drivers need ~100-150ms to release after PreJoinLobby stops its preview stream
        await delayMs(180);
        if (isCancelled) {
          throw firstErr;
        }
        return await navigator.mediaDevices.getUserMedia(constraints);
      }
    };

    const captureHardwareMedia = async () => {
      // Explicitly stop existing tracks BEFORE reacquiring so we never lock our own camera/mic
      if (localStreamRef.current !== null) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(selectedMicId ? { deviceId: { ideal: selectedMicId } } : {}),
      };
      const videoConstraints: MediaTrackConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 24, max: 30 },
        facingMode: 'user',
        ...(selectedCameraId ? { deviceId: { ideal: selectedCameraId } } : {}),
      };

      try {
        const stream = await acquireWithSingleRetry({
          audio: audioConstraints,
          video: videoConstraints,
        });

        if (isCancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        stream.getAudioTracks().forEach((t) => {
          t.enabled = !isMicMutedRef.current;
        });
        stream.getVideoTracks().forEach((t) => {
          t.enabled = !isVideoMutedRef.current;
        });

        localStreamRef.current = stream;
        setLocalStream(stream);
        setMediaError(null);
      } catch (err) {
        const isPermissionDenied =
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');

        if (isPermissionDenied) {
          if (!isCancelled) {
            setMediaError('Camera or microphone permission was denied. Joining in listen/view mode.');
          }
          return;
        }

        try {
          const audioOnlyStream = await acquireWithSingleRetry({
            audio: audioConstraints,
            video: false,
          });

          if (isCancelled) {
            audioOnlyStream.getTracks().forEach((t) => t.stop());
            return;
          }

          audioOnlyStream.getAudioTracks().forEach((t) => {
            t.enabled = !isMicMutedRef.current;
          });

          localStreamRef.current = audioOnlyStream;
          setLocalStream(audioOnlyStream);
          setMediaError('Camera unavailable — joined with audio.');
        } catch {
          if (!isCancelled) {
            setMediaError('Microphone and camera unavailable — joined in view-only mode.');
          }
        }
      }
    };

    void captureHardwareMedia();

    return () => {
      isCancelled = true;
    };
  }, [meetingCode, selectedMicId, selectedCameraId]);

  // Cleanup local media tracks on unmount
  useEffect(() => {
    return () => {
      if (localStreamRef.current !== null) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (screenStreamRef.current !== null) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
    };
  }, []);

  // 2. Sync mic & camera mute states + broadcast live media state to room
  useEffect(() => {
    if (localStream !== null) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !isMicMuted;
      });
    }
    if (meetingCode) {
      void realTimeService.updateMediaState(
        meetingCode,
        isMicMuted,
        isVideoMuted,
        isScreenSharingRef.current,
        screenStreamRef.current?.id ?? null
      );
    }
  }, [localStream, isMicMuted, isVideoMuted, meetingCode]);

  // 3. Adaptive Multi-User Mesh Bandwidth & Economy Scaling (2-8 full grid; 9+ Active Speaker mode)
  const peerCount = connectedUserIds.length + 1;
  useEffect(() => {
    const economy = peerCount >= 9;
    setIsLargeRoomEconomyMode(economy);

    const shouldTransmitSelfCamera =
      !isVideoMuted &&
      (!economy || isHostOrAdmin || isSpotlightedSelf || isScreenSharingActive || isSpeaking);

    if (localStream !== null) {
      localStream.getVideoTracks().forEach((track) => {
        track.enabled = shouldTransmitSelfCamera;
      });
    }

    if (Platform.OS !== 'web') return;

    let maxBitrate = 1_200_000;
    let scaleResolutionDownBy = 1.0;
    if (peerCount >= 7) {
      maxBitrate = 320_000;
      scaleResolutionDownBy = 2.0;
    } else if (peerCount >= 4) {
      maxBitrate = 600_000;
      scaleResolutionDownBy = 1.5;
    }

    cameraSenderMapRef.current.forEach((sender) => {
      try {
        const params = sender.getParameters();
        if (params.encodings && params.encodings.length > 0 && params.encodings[0] !== undefined) {
          params.encodings[0].maxBitrate = maxBitrate;
          params.encodings[0].scaleResolutionDownBy = scaleResolutionDownBy;
          void sender.setParameters(params).catch(() => {
            // Ignore browser encoding parameter constraint error
          });
        }
      } catch {
        // Ignore unsupported getParameters
      }
    });
  }, [peerCount, localStream, isVideoMuted, isHostOrAdmin, isSpotlightedSelf, isScreenSharingActive, isSpeaking]);

  // 4. Multi-Peer Speaking Activity Detection (Local + All Remote Peers; only active inside a meeting)
  useEffect(() => {
    if (Platform.OS !== 'web' || !meetingCode) {
      setIsSpeaking(false);
      setSpeakingUserIds([]);
      return;
    }

    const audioCtx = createBrowserAudioContext();
    if (audioCtx === null) return;

    const analysers = new Map<
      string,
      { analyser: AnalyserNode; bins: Uint8Array<ArrayBuffer>; source: MediaStreamAudioSourceNode }
    >();

    const attachAnalyser = (key: string, stream: MediaStream | null) => {
      if (stream === null || stream.getAudioTracks().length === 0) return;
      try {
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);
        const bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analysers.set(key, { analyser, bins, source });
      } catch {
        // Ignore stream source error
      }
    };

    if (!isMicMuted && localStream !== null) {
      attachAnalyser(currentUserId ?? 'self', localStream);
    }

    Object.entries(remoteStreams).forEach(([key, stream]) => {
      // Only attach per userId (skip duplicate connId keys when mapped)
      const isConnId = peerConnections.current.has(key);
      if (!isConnId) {
        attachAnalyser(key, stream);
      }
    });

    const interval = setInterval(() => {
      const activeSpeakers: string[] = [];
      analysers.forEach(({ analyser, bins }, userIdKey) => {
        const peerMuted =
          userIdKey !== (currentUserId ?? 'self') && peerMediaStatesRef.current[userIdKey]?.isMicMuted;
        if (peerMuted) return;

        analyser.getByteFrequencyData(bins);
        let sum = 0;
        for (let i = 0; i < bins.length; i++) {
          sum += bins[i] ?? 0;
        }
        const avg = sum / bins.length;
        if (avg > 16) {
          activeSpeakers.push(userIdKey);
        }
      });

      const selfKey = currentUserId ?? 'self';
      setIsSpeaking(activeSpeakers.includes(selfKey));
      setSpeakingUserIds(activeSpeakers);
    }, 220);

    return () => {
      clearInterval(interval);
      analysers.forEach(({ source }) => {
        try {
          source.disconnect();
        } catch {
          // ignore
        }
      });
      if (audioCtx.state !== 'closed') {
        void audioCtx.close();
      }
    };
  }, [meetingCode, localStream, remoteStreams, isMicMuted, currentUserId]);

  const flushPendingIceCandidates = useCallback(async (connId: string, pc: RTCPeerConnection) => {
    const queue = pendingIceCandidatesRef.current.get(connId);
    if (queue !== undefined && queue.length > 0) {
      pendingIceCandidatesRef.current.delete(connId);
      for (const candidate of queue) {
        if (pc.connectionState === 'closed' || pc.signalingState === 'closed') {
          break;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.warn('[WebRTC] Error adding queued ICE candidate:', err);
        }
      }
    }
  }, []);

  // Unified Plan transceiver & track binder:
  // - When `createMissingTransceivers === true` (offerer / renegotiation): ensures bidirectional audio+video transceivers exist.
  // - When `createMissingTransceivers === false` (answering peer right after setRemoteDescription(offer)):
  //   NEVER calls addTransceiver() so existing remote-created m-line transceivers are promoted to `sendrecv`
  //   and answered symmetrically without orphaned mid=null transceivers!
  const attachLocalTracksToPeer = useCallback(
    async (
      targetConnectionId: string,
      pc: RTCPeerConnection,
      createMissingTransceivers: boolean
    ): Promise<boolean> => {
      if (pc.connectionState === 'closed' || pc.signalingState === 'closed') {
        return false;
      }

      let needsNegotiation = false;
      const stream = localStreamRef.current;
      const audioTrack = stream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;
      const videoTrack = stream?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
      const screenSenders = screenSendersMapRef.current.get(targetConnectionId) ?? [];

      // --- AUDIO ---
      let audioSender = audioSenderMapRef.current.get(targetConnectionId);
      if (!audioSender || !pc.getSenders().includes(audioSender)) {
        const existingAudioTransceiver = pc
          .getTransceivers()
          .find(
            (t) =>
              t.currentDirection !== 'stopped' &&
              t.direction !== 'stopped' &&
              (t.receiver.track.kind === 'audio' || t.sender.track?.kind === 'audio')
          );

        if (existingAudioTransceiver) {
          if (
            existingAudioTransceiver.direction === 'recvonly' ||
            existingAudioTransceiver.direction === 'inactive'
          ) {
            existingAudioTransceiver.direction = 'sendrecv';
            if (createMissingTransceivers) {
              needsNegotiation = true;
            }
          }
          audioSender = existingAudioTransceiver.sender;
          audioSenderMapRef.current.set(targetConnectionId, audioSender);
        } else if (createMissingTransceivers && typeof pc.addTransceiver === 'function') {
          try {
            const tr = pc.addTransceiver(audioTrack ?? 'audio', {
              direction: 'sendrecv',
              streams: stream ? [stream] : [],
            });
            audioSender = tr.sender;
            audioSenderMapRef.current.set(targetConnectionId, audioSender);
            needsNegotiation = true;
          } catch {
            // Fall through to addTrack if available
          }
        }
      } else {
        // Ensure existing mapped audio transceiver is sendrecv
        const mappedTransceiver = pc.getTransceivers().find((t) => t.sender === audioSender);
        if (
          mappedTransceiver &&
          (mappedTransceiver.direction === 'recvonly' || mappedTransceiver.direction === 'inactive')
        ) {
          mappedTransceiver.direction = 'sendrecv';
          if (createMissingTransceivers) {
            needsNegotiation = true;
          }
        }
      }

      if (audioTrack !== null) {
        if (audioSender && pc.getSenders().includes(audioSender)) {
          const hadNoTrack = audioSender.track === null;
          if (audioSender.track !== audioTrack) {
            try {
              await audioSender.replaceTrack(audioTrack);
              bindSenderStreams(audioSender, stream);
              if (hadNoTrack && createMissingTransceivers) {
                needsNegotiation = true;
              }
            } catch (err) {
              console.warn('[WebRTC] Failed to replace audio track:', err);
            }
          } else {
            bindSenderStreams(audioSender, stream);
          }
        } else if (createMissingTransceivers && stream !== null) {
          try {
            const sender = pc.addTrack(audioTrack, stream);
            audioSenderMapRef.current.set(targetConnectionId, sender);
            needsNegotiation = true;
          } catch {
            // Track already added
          }
        } else {
          // Answering an offer that lacked an audio m-line; schedule follow-up offer once stable
          needsNegotiation = true;
        }
      }

      // --- CAMERA VIDEO ---
      let camSender = cameraSenderMapRef.current.get(targetConnectionId);
      if (!camSender || !pc.getSenders().includes(camSender)) {
        const existingVideoTransceiver = pc
          .getTransceivers()
          .find(
            (t) =>
              t.currentDirection !== 'stopped' &&
              t.direction !== 'stopped' &&
              (t.receiver.track.kind === 'video' || t.sender.track?.kind === 'video') &&
              !screenSenders.includes(t.sender)
          );

        if (existingVideoTransceiver) {
          if (
            existingVideoTransceiver.direction === 'recvonly' ||
            existingVideoTransceiver.direction === 'inactive'
          ) {
            existingVideoTransceiver.direction = 'sendrecv';
            if (createMissingTransceivers) {
              needsNegotiation = true;
            }
          }
          camSender = existingVideoTransceiver.sender;
          cameraSenderMapRef.current.set(targetConnectionId, camSender);
        } else if (createMissingTransceivers && typeof pc.addTransceiver === 'function') {
          try {
            const tr = pc.addTransceiver(videoTrack ?? 'video', {
              direction: 'sendrecv',
              streams: stream ? [stream] : [],
            });
            camSender = tr.sender;
            cameraSenderMapRef.current.set(targetConnectionId, camSender);
            needsNegotiation = true;
          } catch {
            // Fall through to addTrack if available
          }
        }
      } else {
        const mappedTransceiver = pc.getTransceivers().find((t) => t.sender === camSender);
        if (
          mappedTransceiver &&
          (mappedTransceiver.direction === 'recvonly' || mappedTransceiver.direction === 'inactive')
        ) {
          mappedTransceiver.direction = 'sendrecv';
          if (createMissingTransceivers) {
            needsNegotiation = true;
          }
        }
      }

      if (videoTrack !== null) {
        if (camSender && pc.getSenders().includes(camSender)) {
          const hadNoTrack = camSender.track === null;
          if (camSender.track !== videoTrack) {
            try {
              await camSender.replaceTrack(videoTrack);
              bindSenderStreams(camSender, stream);
              if (hadNoTrack && createMissingTransceivers) {
                needsNegotiation = true;
              }
            } catch (err) {
              console.warn('[WebRTC] Failed to replace video track:', err);
            }
          } else {
            bindSenderStreams(camSender, stream);
          }
        } else if (createMissingTransceivers && stream !== null) {
          try {
            const sender = pc.addTrack(videoTrack, stream);
            cameraSenderMapRef.current.set(targetConnectionId, sender);
            needsNegotiation = true;
          } catch {
            // Track already added
          }
        } else {
          // Answering an offer that lacked a video m-line; schedule follow-up offer once stable
          needsNegotiation = true;
        }
      }

      // --- SCREEN SHARE ---
      // Screen share adds a distinct m-line; only add when creating an offer (or flag follow-up offer after Answer)
      const activeScreen = screenStreamRef.current;
      if (activeScreen !== null) {
        const existingScreenSenders = screenSendersMapRef.current.get(targetConnectionId) ?? [];
        if (existingScreenSenders.length === 0) {
          if (createMissingTransceivers) {
            const added: RTCRtpSender[] = [];
            activeScreen.getTracks().forEach((sTrack) => {
              try {
                added.push(pc.addTrack(sTrack, activeScreen));
                needsNegotiation = true;
              } catch {
                // Ignore duplicate
              }
            });
            if (added.length > 0) {
              screenSendersMapRef.current.set(targetConnectionId, added);
            }
          } else {
            needsNegotiation = true;
          }
        }
      }

      return needsNegotiation;
    },
    []
  );

  // Must always be invoked from inside `enqueuePeerTask(peerSignalQueuesRef.current, targetConnectionId, ...)`
  const negotiateWithPeerInternal = useCallback(
    async (targetConnectionId: string, pc: RTCPeerConnection) => {
      if (pc.connectionState === 'closed' || pc.signalingState === 'closed') {
        return;
      }
      if (makingOfferRef.current.get(targetConnectionId) === true || pc.signalingState !== 'stable') {
        pendingNegotiationRef.current.set(targetConnectionId, true);
        return;
      }

      try {
        makingOfferRef.current.set(targetConnectionId, true);
        suppressNegotiationNeededRef.current.set(targetConnectionId, true);
        pendingNegotiationRef.current.set(targetConnectionId, false);

        // Ensure offer carries both audio & video sendrecv m-lines + any active local/screen tracks
        await attachLocalTracksToPeer(targetConnectionId, pc, true);

        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') {
          pendingNegotiationRef.current.set(targetConnectionId, true);
          return;
        }
        await pc.setLocalDescription(offer);
        const localDesc = pc.localDescription;
        if (localDesc && localDesc.sdp) {
          await realTimeService.sendWebRtcSignal(targetConnectionId, 'offer', localDesc.sdp);
        }
      } catch (err) {
        console.warn('[WebRTC] Negotiation offer failed:', err);
      } finally {
        makingOfferRef.current.set(targetConnectionId, false);
        suppressNegotiationNeededRef.current.set(targetConnectionId, false);
      }
    },
    [attachLocalTracksToPeer]
  );

  const cleanupPeerConnection = useCallback(
    (targetConnectionId: string) => {
      const timer = disconnectTimersRef.current.get(targetConnectionId);
      if (timer !== undefined) {
        clearTimeout(timer);
        disconnectTimersRef.current.delete(targetConnectionId);
      }

      const pc = peerConnections.current.get(targetConnectionId);
      if (pc !== undefined) {
        pc.onnegotiationneeded = null;
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
        peerConnections.current.delete(targetConnectionId);
      }

      pendingIceCandidatesRef.current.delete(targetConnectionId);
      makingOfferRef.current.delete(targetConnectionId);
      suppressNegotiationNeededRef.current.delete(targetConnectionId);
      pendingNegotiationRef.current.delete(targetConnectionId);
      ignoreOfferRef.current.delete(targetConnectionId);
      isSettingRemoteAnswerPendingRef.current.delete(targetConnectionId);
      cameraSenderMapRef.current.delete(targetConnectionId);
      audioSenderMapRef.current.delete(targetConnectionId);
      screenSendersMapRef.current.delete(targetConnectionId);
      peerReceivedStreamsRef.current.delete(targetConnectionId);
      emittedCameraStreamsRef.current.delete(targetConnectionId);
      emittedScreenStreamsRef.current.delete(targetConnectionId);
      peerSignalQueuesRef.current.delete(targetConnectionId);

      rebuildRemoteStreamMaps();
    },
    [rebuildRemoteStreamMaps]
  );

  // Creates or returns an RTCPeerConnection after ICE servers are ready.
  // Intentionally does NOT pre-create transceivers so answering peers cleanly bind to remote m-lines.
  const ensurePeerConnection = useCallback(
    async (targetConnectionId: string): Promise<RTCPeerConnection> => {
      const existing = peerConnections.current.get(targetConnectionId);
      if (existing !== undefined && existing.connectionState !== 'closed') {
        return existing;
      }

      await iceServersReadyPromiseRef.current;

      // Re-check after awaiting ICE servers in case another queued step created it
      const existingAfterWait = peerConnections.current.get(targetConnectionId);
      if (existingAfterWait !== undefined && existingAfterWait.connectionState !== 'closed') {
        return existingAfterWait;
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });

      pc.onnegotiationneeded = () => {
        if (suppressNegotiationNeededRef.current.get(targetConnectionId) === true) {
          return;
        }
        // Polite peer never fires an initial offer before receiving the impolite peer's offer
        if (
          pc.remoteDescription === null &&
          isDeterministicPolitePeer(selfConnectionIdRef.current, targetConnectionId)
        ) {
          return;
        }
        void enqueuePeerTask(peerSignalQueuesRef.current, targetConnectionId, async () => {
          const currentPc = peerConnections.current.get(targetConnectionId);
          if (currentPc !== pc || currentPc.connectionState === 'closed') return;
          await negotiateWithPeerInternal(targetConnectionId, currentPc);
        });
      };

      pc.onicecandidate = (event) => {
        if (event.candidate !== null && meetingCode) {
          void realTimeService.sendWebRtcSignal(
            targetConnectionId,
            'ice',
            JSON.stringify(event.candidate)
          );
        }
      };

      pc.ontrack = (event) => {
        let targetStream = event.streams && event.streams[0] ? event.streams[0] : null;
        const connStreams =
          peerReceivedStreamsRef.current.get(targetConnectionId) ?? new Map<string, MediaStream>();

        if (targetStream === null) {
          const fallbackId = `fallback_${targetConnectionId}`;
          const existingFallback = connStreams.get(fallbackId);
          if (existingFallback) {
            if (!existingFallback.getTracks().some((t) => t.id === event.track.id)) {
              existingFallback.addTrack(event.track);
            }
            targetStream = existingFallback;
          } else {
            targetStream = new MediaStream([event.track]);
            connStreams.set(fallbackId, targetStream);
          }
        } else {
          if (!targetStream.getTracks().some((t) => t.id === event.track.id)) {
            targetStream.addTrack(event.track);
          }
          connStreams.set(targetStream.id, targetStream);
        }

        event.track.onunmute = () => {
          rebuildRemoteStreamMaps();
        };

        event.track.onmute = () => {
          rebuildRemoteStreamMaps();
        };

        event.track.onended = () => {
          rebuildRemoteStreamMaps();
        };

        peerReceivedStreamsRef.current.set(targetConnectionId, connStreams);
        rebuildRemoteStreamMaps();
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          const pendingTimer = disconnectTimersRef.current.get(targetConnectionId);
          if (pendingTimer !== undefined) {
            clearTimeout(pendingTimer);
            disconnectTimersRef.current.delete(targetConnectionId);
          }
        } else if (pc.connectionState === 'disconnected') {
          if (!disconnectTimersRef.current.has(targetConnectionId)) {
            const graceTimer = setTimeout(() => {
              disconnectTimersRef.current.delete(targetConnectionId);
              if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
                void enqueuePeerTask(peerSignalQueuesRef.current, targetConnectionId, async () => {
                  const currentPc = peerConnections.current.get(targetConnectionId);
                  if (currentPc !== pc || currentPc.connectionState === 'closed') return;
                  try {
                    currentPc.restartIce();
                    await negotiateWithPeerInternal(targetConnectionId, currentPc);
                  } catch {
                    cleanupPeerConnection(targetConnectionId);
                  }
                });
              }
            }, 3500);
            disconnectTimersRef.current.set(targetConnectionId, graceTimer);
          }
        } else if (pc.connectionState === 'failed') {
          void enqueuePeerTask(peerSignalQueuesRef.current, targetConnectionId, async () => {
            const currentPc = peerConnections.current.get(targetConnectionId);
            if (currentPc !== pc || currentPc.connectionState === 'closed') return;
            try {
              currentPc.restartIce();
              await negotiateWithPeerInternal(targetConnectionId, currentPc);
            } catch {
              cleanupPeerConnection(targetConnectionId);
            }
          });
        } else if (pc.connectionState === 'closed') {
          cleanupPeerConnection(targetConnectionId);
        }
      };

      peerConnections.current.set(targetConnectionId, pc);
      return pc;
    },
    [meetingCode, negotiateWithPeerInternal, cleanupPeerConnection, rebuildRemoteStreamMaps]
  );

  // 5. Whenever localStream initializes or changes, attach/replace tracks on all active PeerConnections & renegotiate safely
  useEffect(() => {
    if (localStream === null) return;

    peerConnections.current.forEach((pc, targetConnId) => {
      void enqueuePeerTask(peerSignalQueuesRef.current, targetConnId, async () => {
        const currentPc = peerConnections.current.get(targetConnId);
        if (currentPc !== pc || currentPc.connectionState === 'closed') return;

        // If we're the polite peer and haven't received the initial offer yet, let onReceiveWebRtcOffer bind the tracks
        if (
          currentPc.remoteDescription === null &&
          isDeterministicPolitePeer(selfConnectionIdRef.current, targetConnId)
        ) {
          return;
        }

        suppressNegotiationNeededRef.current.set(targetConnId, true);
        let needsNegotiation = false;
        try {
          needsNegotiation = await attachLocalTracksToPeer(targetConnId, currentPc, true);
        } finally {
          suppressNegotiationNeededRef.current.set(targetConnId, false);
        }

        if (needsNegotiation) {
          if (currentPc.signalingState === 'stable') {
            await negotiateWithPeerInternal(targetConnId, currentPc);
          } else {
            pendingNegotiationRef.current.set(targetConnId, true);
          }
        }
      });
    });

    if (meetingCode) {
      void realTimeService.updateMediaState(
        meetingCode,
        isMicMutedRef.current,
        isVideoMutedRef.current,
        isScreenSharingRef.current,
        screenStreamRef.current?.id ?? null
      );
    }
  }, [localStream, meetingCode, attachLocalTracksToPeer, negotiateWithPeerInternal]);

  // 6. SignalR Room Snapshot, Media State & Serialized Perfect Negotiation Listeners
  useEffect(() => {
    if (!meetingCode) return;

    const registerPeerState = (peer: ActiveRoomPeerSnapshot) => {
      if (!peer.connectionId) return;
      if (peer.connectionId === selfConnectionIdRef.current) return;

      if (peer.userId) {
        // Clean up any stale connectionId mapped to this same userId so old closed connections don't shadow the new one
        connectionToUserRef.current.forEach((uId, oldConnId) => {
          if (uId === peer.userId && oldConnId !== peer.connectionId) {
            cleanupPeerConnection(oldConnId);
            connectionToUserRef.current.delete(oldConnId);
          }
        });
        connectionToUserRef.current.set(peer.connectionId, peer.userId);
        setConnectedUserIds((prev) => (prev.includes(peer.userId) ? prev : [...prev, peer.userId]));
      }
      const key = peer.userId || peer.connectionId;
      setPeerMediaStates((prev) => {
        const next: Record<string, PeerLiveMediaState> = {
          ...prev,
          [key]: {
            connectionId: peer.connectionId,
            userId: peer.userId,
            isMicMuted: Boolean(peer.isMicMuted || peer.isMutedByHost),
            isVideoMuted: Boolean(peer.isVideoMuted),
            isScreenSharing: Boolean(peer.isScreenSharing),
            screenStreamId: peer.screenStreamId ?? null,
          },
        };
        peerMediaStatesRef.current = next;
        return next;
      });
    };

    const unsubSnapshot = realTimeService.onRoomJoinedSnapshot((snapshot) => {
      if (snapshot.meetingCode !== meetingCode) return;
      selfConnectionIdRef.current = snapshot.selfConnectionId;
      onRoomSnapshotRef.current?.(snapshot);

      if (Array.isArray(snapshot.activePeers)) {
        snapshot.activePeers.forEach((peer) => {
          if (!peer.connectionId || peer.connectionId === snapshot.selfConnectionId) return;
          registerPeerState(peer);

          if (Platform.OS === 'web') {
            const peerConnId = peer.connectionId;
            void enqueuePeerTask(peerSignalQueuesRef.current, peerConnId, async () => {
              const pc = await ensurePeerConnection(peerConnId);
              // Only the impolite peer initiates the initial offer so simultaneous joiners never trigger glare
              if (!isDeterministicPolitePeer(selfConnectionIdRef.current, peerConnId)) {
                await negotiateWithPeerInternal(peerConnId, pc);
              }
            });
          }
        });
      }

      void realTimeService.updateMediaState(
        meetingCode,
        isMicMutedRef.current,
        isVideoMutedRef.current,
        isScreenSharingRef.current,
        screenStreamRef.current?.id ?? null
      );
    });

    const unsubJoined = realTimeService.onParticipantJoined((payload) => {
      const connectionId = payload.connectionId;
      if (!connectionId || connectionId === selfConnectionIdRef.current) return;

      registerPeerState(payload);
      onPeerJoinedRef.current?.(payload);

      if (Platform.OS !== 'web') return;

      void enqueuePeerTask(peerSignalQueuesRef.current, connectionId, async () => {
        const pc = await ensurePeerConnection(connectionId);
        // Only the impolite peer initiates the initial offer (deterministic tie-breaker)
        if (
          selfConnectionIdRef.current.length > 0 &&
          !isDeterministicPolitePeer(selfConnectionIdRef.current, connectionId)
        ) {
          await negotiateWithPeerInternal(connectionId, pc);
        }
      });
    });

    const unsubMediaState = realTimeService.onParticipantMediaStateChanged(
      (payload: ParticipantMediaStatePayload) => {
        // Ignore our own echoed media state broadcasts
        if (
          (selfConnectionIdRef.current.length > 0 &&
            payload.connectionId === selfConnectionIdRef.current) ||
          (currentUserIdRef.current && payload.userId === currentUserIdRef.current)
        ) {
          return;
        }

        if (payload.userId) {
          connectionToUserRef.current.set(payload.connectionId, payload.userId);
        }
        const key = payload.userId || payload.connectionId;
        setPeerMediaStates((prev) => {
          const next: Record<string, PeerLiveMediaState> = {
            ...prev,
            [key]: {
              connectionId: payload.connectionId,
              userId: payload.userId,
              isMicMuted: payload.isMicMuted,
              isVideoMuted: payload.isVideoMuted,
              isScreenSharing: payload.isScreenSharing,
              screenStreamId: payload.screenStreamId ?? null,
            },
          };
          peerMediaStatesRef.current = next;
          return next;
        });
        rebuildRemoteStreamMaps();
      }
    );

    const unsubOffer = realTimeService.onReceiveWebRtcOffer((senderConnectionId, senderUserId, sdp) => {
      if (Platform.OS !== 'web') return;
      if (!senderConnectionId || senderConnectionId === selfConnectionIdRef.current) return;

      if (senderUserId) {
        connectionToUserRef.current.set(senderConnectionId, senderUserId);
        setConnectedUserIds((prev) => (prev.includes(senderUserId) ? prev : [...prev, senderUserId]));
      }

      void enqueuePeerTask(peerSignalQueuesRef.current, senderConnectionId, async () => {
        const pc = await ensurePeerConnection(senderConnectionId);
        if (pc.connectionState === 'closed' || pc.signalingState === 'closed') return;

        const polite = isDeterministicPolitePeer(selfConnectionIdRef.current, senderConnectionId);
        const makingOffer = makingOfferRef.current.get(senderConnectionId) === true;
        const isSettingAnswer = isSettingRemoteAnswerPendingRef.current.get(senderConnectionId) === true;

        const ignoreOffer = shouldIgnoreIncomingOffer({
          polite,
          makingOffer,
          signalingState: pc.signalingState,
          isSettingRemoteAnswerPending: isSettingAnswer,
        });

        ignoreOfferRef.current.set(senderConnectionId, ignoreOffer);
        if (ignoreOffer) {
          return;
        }

        suppressNegotiationNeededRef.current.set(senderConnectionId, true);
        try {
          if (needsExplicitRollback(pc.signalingState)) {
            await Promise.all([
              pc.setLocalDescription({ type: 'rollback' }),
              pc.setRemoteDescription({ type: 'offer', sdp }),
            ]);
          } else {
            await pc.setRemoteDescription({ type: 'offer', sdp });
          }

          // Bind local tracks directly onto the transceivers created by setRemoteDescription (createMissingTransceivers=false)
          // so our Answer replies `a=sendrecv` on the exact same m-lines with zero orphaned transceivers!
          const needsFollowUpOffer = await attachLocalTracksToPeer(senderConnectionId, pc, false);
          await flushPendingIceCandidates(senderConnectionId, pc);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const localDesc = pc.localDescription;
          if (localDesc && localDesc.sdp) {
            await realTimeService.sendWebRtcSignal(senderConnectionId, 'answer', localDesc.sdp);
          }

          rebuildRemoteStreamMaps();

          if (
            (needsFollowUpOffer || pendingNegotiationRef.current.get(senderConnectionId) === true) &&
            pc.signalingState === 'stable'
          ) {
            pendingNegotiationRef.current.set(senderConnectionId, false);
            await negotiateWithPeerInternal(senderConnectionId, pc);
          }
        } catch (err) {
          console.warn('[WebRTC] Failed to process offer and send answer:', err);
        } finally {
          suppressNegotiationNeededRef.current.set(senderConnectionId, false);
        }
      });
    });

    const unsubAnswer = realTimeService.onReceiveWebRtcAnswer((senderConnectionId, senderUserId, sdp) => {
      if (Platform.OS !== 'web') return;
      if (!senderConnectionId || senderConnectionId === selfConnectionIdRef.current) return;

      if (senderUserId) {
        connectionToUserRef.current.set(senderConnectionId, senderUserId);
        setConnectedUserIds((prev) => (prev.includes(senderUserId) ? prev : [...prev, senderUserId]));
      }

      void enqueuePeerTask(peerSignalQueuesRef.current, senderConnectionId, async () => {
        // Always reset ignoreOffer on receiving an answer so ICE candidates from this peer are never dropped
        ignoreOfferRef.current.set(senderConnectionId, false);

        const pc = peerConnections.current.get(senderConnectionId);
        if (pc === undefined || pc.connectionState === 'closed') return;
        if (pc.signalingState !== 'have-local-offer') return;

        try {
          isSettingRemoteAnswerPendingRef.current.set(senderConnectionId, true);
          await pc.setRemoteDescription({ type: 'answer', sdp });
          isSettingRemoteAnswerPendingRef.current.set(senderConnectionId, false);
          await flushPendingIceCandidates(senderConnectionId, pc);
          rebuildRemoteStreamMaps();

          if (
            pendingNegotiationRef.current.get(senderConnectionId) === true &&
            getPeerSignalingState(pc) === 'stable'
          ) {
            pendingNegotiationRef.current.set(senderConnectionId, false);
            await negotiateWithPeerInternal(senderConnectionId, pc);
          }
        } catch (err) {
          isSettingRemoteAnswerPendingRef.current.set(senderConnectionId, false);
          console.warn('[WebRTC] Failed to apply remote answer:', err);
        }
      });
    });

    const unsubIce = realTimeService.onReceiveIceCandidate(
      (senderConnectionId, senderUserId, candidateJson) => {
        if (Platform.OS !== 'web') return;
        if (!senderConnectionId || senderConnectionId === selfConnectionIdRef.current) return;

        if (senderUserId) {
          connectionToUserRef.current.set(senderConnectionId, senderUserId);
        }

        void enqueuePeerTask(peerSignalQueuesRef.current, senderConnectionId, async () => {
          if (ignoreOfferRef.current.get(senderConnectionId) === true) return;
          if (!candidateJson) return;

          try {
            const parsed: unknown = JSON.parse(candidateJson);
            if (!isIceCandidateInit(parsed)) return;

            const pc = peerConnections.current.get(senderConnectionId);
            if (
              pc !== undefined &&
              pc.connectionState !== 'closed' &&
              pc.remoteDescription !== null &&
              pc.remoteDescription.type
            ) {
              await pc.addIceCandidate(new RTCIceCandidate(parsed));
            } else {
              const queue = pendingIceCandidatesRef.current.get(senderConnectionId) ?? [];
              queue.push(parsed);
              pendingIceCandidatesRef.current.set(senderConnectionId, queue);
            }
          } catch (err) {
            if (ignoreOfferRef.current.get(senderConnectionId) !== true) {
              console.warn('[WebRTC] Failed to add ICE candidate:', err);
            }
          }
        });
      }
    );

    const unsubPeerDisconnected = realTimeService.onPeerDisconnected((connectionId, userId) => {
      if (!connectionId || connectionId === selfConnectionIdRef.current) return;

      const mappedUserId = connectionToUserRef.current.get(connectionId) ?? userId;
      cleanupPeerConnection(connectionId);
      connectionToUserRef.current.delete(connectionId);

      // Only remove user from connectedUserIds/mediaStates if they don't have another active connection
      const hasOtherActiveConn =
        Boolean(mappedUserId) &&
        Array.from(connectionToUserRef.current.values()).some((uId) => uId === mappedUserId);

      if (!hasOtherActiveConn && mappedUserId) {
        setConnectedUserIds((prev) => prev.filter((id) => id !== mappedUserId));
        setPeerMediaStates((prev) => {
          const copy = { ...prev };
          delete copy[mappedUserId];
          delete copy[connectionId];
          peerMediaStatesRef.current = copy;
          return copy;
        });
      }
    });

    const unsubLeft = realTimeService.onParticipantLeft((userId) => {
      if (!userId) return;
      setConnectedUserIds((prev) => prev.filter((id) => id !== userId));
      onPeerLeftRef.current?.(userId);

      const connIdsToClean: string[] = [];
      connectionToUserRef.current.forEach((mappedUser, connId) => {
        if (mappedUser === userId) {
          connIdsToClean.push(connId);
        }
      });

      connIdsToClean.forEach((connId) => {
        cleanupPeerConnection(connId);
        connectionToUserRef.current.delete(connId);
      });

      setPeerMediaStates((prev) => {
        const copy = { ...prev };
        delete copy[userId];
        connIdsToClean.forEach((cid) => delete copy[cid]);
        peerMediaStatesRef.current = copy;
        return copy;
      });

      rebuildRemoteStreamMaps();
    });

    const unsubReconnected = realTimeService.onMeetReconnected(() => {
      // SignalR connectionId changed on reconnect: close stale peer connections and wait for fresh snapshot
      selfConnectionIdRef.current = '';
      Array.from(peerConnections.current.keys()).forEach((cid) => cleanupPeerConnection(cid));
      connectionToUserRef.current.clear();
    });

    return () => {
      unsubSnapshot();
      unsubJoined();
      unsubMediaState();
      unsubOffer();
      unsubAnswer();
      unsubIce();
      unsubPeerDisconnected();
      unsubLeft();
      unsubReconnected();

      selfConnectionIdRef.current = '';
      Array.from(peerConnections.current.keys()).forEach((cid) => cleanupPeerConnection(cid));
      connectionToUserRef.current.clear();
      peerSignalQueuesRef.current.clear();
      suppressNegotiationNeededRef.current.clear();
      emittedCameraStreamsRef.current.clear();
      emittedScreenStreamsRef.current.clear();
      setRemoteStreams({});
      setRemoteScreenStreams({});
      setPeerMediaStates({});
      peerMediaStatesRef.current = {};
      setConnectedUserIds([]);
      setSpeakingUserIds([]);
    };
  }, [
    meetingCode,
    ensurePeerConnection,
    attachLocalTracksToPeer,
    negotiateWithPeerInternal,
    flushPendingIceCandidates,
    cleanupPeerConnection,
    rebuildRemoteStreamMaps,
  ]);

  // 7. Dual-Stream Screen Sharing (keeps presenter webcam alive + notifies all remote viewers)
  const stopScreenShareInternal = useCallback(() => {
    const activeScreen = screenStreamRef.current;
    if (activeScreen !== null) {
      activeScreen.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }

    const entries = Array.from(screenSendersMapRef.current.entries());
    screenSendersMapRef.current.clear();

    entries.forEach(([connId, senders]) => {
      void enqueuePeerTask(peerSignalQueuesRef.current, connId, async () => {
        const pc = peerConnections.current.get(connId);
        if (pc === undefined || pc.connectionState === 'closed') return;
        suppressNegotiationNeededRef.current.set(connId, true);
        try {
          senders.forEach((s) => {
            try {
              pc.removeTrack(s);
            } catch {
              // ignore
            }
          });
        } finally {
          suppressNegotiationNeededRef.current.set(connId, false);
        }
        await negotiateWithPeerInternal(connId, pc);
      });
    });

    setScreenStream(null);
    setIsScreenSharingActive(false);
    isScreenSharingRef.current = false;

    if (meetingCode) {
      void realTimeService.updateMediaState(
        meetingCode,
        isMicMutedRef.current,
        isVideoMutedRef.current,
        false,
        null
      );
    }
  }, [meetingCode, negotiateWithPeerInternal]);

  const toggleScreenShare = useCallback(async () => {
    if (!isScreenShareSupported()) return;

    if (!isScreenSharingActive) {
      try {
        const sStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 15, max: 30 },
          },
          audio: true,
        });

        const screenVideoTrack = sStream.getVideoTracks()[0] ?? null;
        if (screenVideoTrack === null) {
          sStream.getTracks().forEach((t) => t.stop());
          return;
        }

        screenStreamRef.current = sStream;
        setScreenStream(sStream);
        setIsScreenSharingActive(true);
        isScreenSharingRef.current = true;

        if (meetingCode) {
          await realTimeService.updateMediaState(
            meetingCode,
            isMicMutedRef.current,
            isVideoMutedRef.current,
            true,
            sStream.id
          );
        }

        peerConnections.current.forEach((pc, connId) => {
          void enqueuePeerTask(peerSignalQueuesRef.current, connId, async () => {
            const currentPc = peerConnections.current.get(connId);
            if (currentPc !== pc || currentPc.connectionState === 'closed') return;
            suppressNegotiationNeededRef.current.set(connId, true);
            try {
              const addedSenders: RTCRtpSender[] = [];
              sStream.getTracks().forEach((track) => {
                try {
                  addedSenders.push(currentPc.addTrack(track, sStream));
                } catch {
                  // ignore
                }
              });
              screenSendersMapRef.current.set(connId, addedSenders);
            } finally {
              suppressNegotiationNeededRef.current.set(connId, false);
            }
            await negotiateWithPeerInternal(connId, currentPc);
          });
        });

        screenVideoTrack.onended = () => {
          stopScreenShareInternal();
        };
      } catch (err) {
        console.warn('[WebRTC] Screen share cancelled or failed:', err);
      }
    } else {
      stopScreenShareInternal();
    }
  }, [isScreenSharingActive, meetingCode, negotiateWithPeerInternal, stopScreenShareInternal]);

  const stopAllMediaTracks = useCallback(() => {
    stopScreenShareInternal();
    if (localStreamRef.current !== null) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
  }, [stopScreenShareInternal]);

  return {
    localStream,
    screenStream,
    remoteStreams,
    remoteScreenStreams,
    peerMediaStates,
    connectedUserIds,
    speakingUserIds,
    isSpeaking,
    mediaError,
    isScreenSharingActive,
    isLargeRoomEconomyMode,
    toggleScreenShare,
    stopAllMediaTracks,
  };
}
