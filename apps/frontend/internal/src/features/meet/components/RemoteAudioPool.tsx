import React, { useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { applyAudioOutputSink } from '../utils/webDomHelpers';

interface RemoteAudioSinkProps {
  streamId: string;
  stream: MediaStream;
  speakerDeviceId?: string;
  audioElementsRef: React.MutableRefObject<Set<HTMLAudioElement>>;
  onBlockedChange: (streamId: string, blocked: boolean) => void;
}

const RemoteAudioSink: React.FC<RemoteAudioSinkProps> = ({
  streamId,
  stream,
  speakerDeviceId,
  audioElementsRef,
  onBlockedChange,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (Platform.OS !== 'web' || el === null) return;

    audioElementsRef.current.add(el);

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    if (speakerDeviceId) {
      void applyAudioOutputSink(el, speakerDeviceId);
    }

    const attemptPlay = () => {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            onBlockedChange(streamId, false);
          })
          .catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'NotAllowedError') {
              onBlockedChange(streamId, true);
            }
          });
      }
    };

    attemptPlay();

    const handleTrackChange = () => {
      attemptPlay();
    };

    stream.addEventListener('addtrack', handleTrackChange);
    const audioTracks = stream.getAudioTracks();
    audioTracks.forEach((track) => {
      track.addEventListener('unmute', handleTrackChange);
    });

    return () => {
      stream.removeEventListener('addtrack', handleTrackChange);
      audioTracks.forEach((track) => {
        track.removeEventListener('unmute', handleTrackChange);
      });
      audioElementsRef.current.delete(el);
      onBlockedChange(streamId, false);
    };
  }, [streamId, stream, speakerDeviceId, audioElementsRef, onBlockedChange]);

  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    <audio
      ref={(el) => {
        audioRef.current = el;
        if (el !== null) {
          audioElementsRef.current.add(el);
          if (el.srcObject !== stream) {
            el.srcObject = stream;
          }
        }
      }}
      autoPlay
      playsInline
      style={{ display: 'none' }}
    />
  );
};

export interface RemoteAudioPoolProps {
  remoteStreams: Record<string, MediaStream>;
  speakerDeviceId?: string;
  audioElementsRef: React.MutableRefObject<Set<HTMLAudioElement>>;
  onAudioBlockedChange: (blocked: boolean) => void;
}

/**
 * Persistent hidden <audio> sink pool for all remote meeting participants.
 * Stays mounted across layout changes, collapsed filmstrips during screen share,
 * and minimized FloatingMiniCallOverlay navigation so remote voice never cuts out.
 */
export const RemoteAudioPool: React.FC<RemoteAudioPoolProps> = ({
  remoteStreams,
  speakerDeviceId,
  audioElementsRef,
  onAudioBlockedChange,
}) => {
  const blockedIdsRef = useRef<Set<string>>(new Set());

  // Deduplicate streams by MediaStream.id because remoteStreams maps both connId and userId keys
  const uniqueAudioStreams = useMemo(() => {
    const seen = new Map<string, MediaStream>();
    Object.values(remoteStreams).forEach((stream) => {
      const hasLiveAudio = stream.getAudioTracks().some((t) => t.readyState !== 'ended');
      if (hasLiveAudio && !seen.has(stream.id)) {
        seen.set(stream.id, stream);
      }
    });
    return Array.from(seen.entries());
  }, [remoteStreams]);

  const handleBlockedChange = useMemo(() => {
    return (streamId: string, blocked: boolean) => {
      if (blocked) {
        blockedIdsRef.current.add(streamId);
      } else {
        blockedIdsRef.current.delete(streamId);
      }
      onAudioBlockedChange(blockedIdsRef.current.size > 0);
    };
  }, [onAudioBlockedChange]);

  useEffect(() => {
    const activeIds = new Set(uniqueAudioStreams.map(([id]) => id));
    Array.from(blockedIdsRef.current).forEach((id) => {
      if (!activeIds.has(id)) {
        blockedIdsRef.current.delete(id);
      }
    });
    onAudioBlockedChange(blockedIdsRef.current.size > 0);
  }, [uniqueAudioStreams, onAudioBlockedChange]);

  if (Platform.OS !== 'web' || uniqueAudioStreams.length === 0) {
    return null;
  }

  return (
    <>
      {uniqueAudioStreams.map(([streamId, stream]) => (
        <RemoteAudioSink
          key={streamId}
          streamId={streamId}
          stream={stream}
          speakerDeviceId={speakerDeviceId}
          audioElementsRef={audioElementsRef}
          onBlockedChange={handleBlockedChange}
        />
      ))}
    </>
  );
};
