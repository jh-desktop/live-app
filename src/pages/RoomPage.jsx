import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { doc, onSnapshot, deleteDoc } from 'firebase/firestore'
import { db } from '../firebase'
import {
  LiveKitRoom,
  useTracks,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  VideoTrack,
  RoomAudioRenderer,
} from '@livekit/components-react'
import { Track, RoomEvent, ConnectionState } from 'livekit-client'

/* ── Token fetch ─────────────────────── */
async function fetchToken(roomId, uid, name, isHost) {
  const res = await fetch(
    `/api/token?room=${roomId}&identity=${uid}&name=${encodeURIComponent(name)}&isHost=${isHost}`
  )
  if (!res.ok) throw new Error('token fetch failed')
  const { token } = await res.json()
  return token
}

/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   RoomPage — handles token + Firestore
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */
export default function RoomPage({ user }) {
  const { id: roomId } = useParams()
  const navigate       = useNavigate()
  const [token, setToken]   = useState(null)
  const [room, setRoom]     = useState(null)
  const [isHost, setIsHost] = useState(false)
  const tokenFetched = useRef(false)
  const isHostRef    = useRef(false)
  const leftRef      = useRef(false)

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'rooms', roomId), async snap => {
      if (!snap.exists()) {
        if (!leftRef.current) navigate('/', { replace: true })
        return
      }
      const data = snap.data()
      setRoom({ id: snap.id, ...data })
      const host = data.hostUid === user.uid
      setIsHost(host)
      isHostRef.current = host

      if (!tokenFetched.current) {
        tokenFetched.current = true
        try {
          const t = await fetchToken(roomId, user.uid, user.displayName || user.email, host)
          setToken(t)
        } catch {
          navigate('/', { replace: true })
        }
      }
    })
    return unsub
  }, [roomId, user.uid])

  // Clean up room when host closes tab / navigates away
  useEffect(() => {
    return () => {
      if (isHostRef.current && !leftRef.current) {
        deleteDoc(doc(db, 'rooms', roomId)).catch(() => {})
      }
    }
  }, [roomId])

  const handleLeave = useCallback(async () => {
    if (isHostRef.current) {
      if (!window.confirm('방송을 종료하시겠습니까?')) return
      leftRef.current = true
      await deleteDoc(doc(db, 'rooms', roomId)).catch(() => {})
    }
    navigate('/', { replace: true })
  }, [roomId, navigate])

  // Android 백버튼 처리
  useEffect(() => {
    window.history.pushState(null, '', window.location.pathname)
    const handler = () => {
      window.history.pushState(null, '', window.location.pathname)
      handleLeave()
    }
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [handleLeave])

  if (!token || !room) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100vh', background:'#07070f' }}>
      <div className="spinner" />
    </div>
  )

  return (
    <LiveKitRoom
      serverUrl={import.meta.env.VITE_LIVEKIT_URL}
      token={token}
      connect={true}
      audio={false}
      video={false}
    >
      <InnerRoom room={room} isHost={isHost} user={user} onLeave={handleLeave} roomId={roomId} />
    </LiveKitRoom>
  )
}

/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   InnerRoom — inside LiveKitRoom context
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */
function InnerRoom({ room, isHost, user, onLeave, roomId }) {
  const lkRoom                     = useRoomContext()
  const { localParticipant }       = useLocalParticipant()
  const participants               = useParticipants()
  const [chat, setChat]            = useState([])
  const [chatInput, setChatInput]  = useState('')
  const [camOn, setCamOn]          = useState(false)
  const [micOn, setMicOn]          = useState(false)
  const [screenOn, setScreenOn]    = useState(false)
  const [facingMode, setFacingMode] = useState('user')
  const [broadcasting, setBroadcasting] = useState(false)
  const [connected, setConnected]  = useState(false)
  const [toast, setToast]          = useState('')
  const chatEndRef                 = useRef(null)
  const screenMediaRef             = useRef(null)  // 현재 화면공유 MediaStreamTrack

  const videoTracks = useTracks(
    [
      { source: Track.Source.ScreenShare, withPlaceholder: false },
      { source: Track.Source.Camera,      withPlaceholder: false },
    ],
    { onlySubscribed: false }
  )

  const mainTrack =
    videoTracks.find(t => t.source === Track.Source.ScreenShare) ||
    videoTracks.find(t => t.source === Track.Source.Camera)

  // 연결 상태 감지
  useEffect(() => {
    if (!lkRoom) return
    const update = () => setConnected(lkRoom.state === ConnectionState.Connected)
    update()
    lkRoom.on(RoomEvent.ConnectionStateChanged, update)
    return () => lkRoom.off(RoomEvent.ConnectionStateChanged, update)
  }, [lkRoom])

  // 채팅 DataChannel
  useEffect(() => {
    if (!lkRoom) return
    const handler = (data) => {
      try {
        const msg = JSON.parse(new TextDecoder().decode(data))
        if (msg.type === 'chat') {
          setChat(prev => [...prev, { ...msg, id: Date.now() + Math.random() }])
        }
      } catch {}
    }
    lkRoom.on(RoomEvent.DataReceived, handler)
    return () => lkRoom.off(RoomEvent.DataReceived, handler)
  }, [lkRoom])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat])

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const copyCode = () => {
    navigator.clipboard.writeText(roomId).catch(() => {})
    showToast('방 코드 복사됨!')
  }

  const sendChat = () => {
    if (!chatInput.trim() || !localParticipant) return
    const msg = { type: 'chat', sender: user.displayName || user.email, text: chatInput.trim(), isHost }
    try {
      localParticipant.publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable: true })
    } catch {}
    setChat(prev => [...prev, { ...msg, id: Date.now(), isSelf: true }])
    setChatInput('')
  }

  const startCamera = async () => {
    if (!connected) { showToast('아직 방에 연결 중이에요'); return }
    try {
      await localParticipant.setCameraEnabled(true)
      await localParticipant.setMicrophoneEnabled(true)
      setCamOn(true); setMicOn(true)
      setBroadcasting(true)
    } catch (e) {
      showToast(`카메라 접근 실패: ${e.message || e.name}`)
    }
  }

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || !!window.navigator.standalone
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  const canScreenShare = !!(navigator.mediaDevices?.getDisplayMedia) && !isStandalone

  // 화면공유 중단 (내부 공통 처리)
  const doStopScreen = async () => {
    try {
      if (screenMediaRef.current) {
        // 브라우저 미디어 트랙 중단
        screenMediaRef.current.stop()
        // LiveKit에서 언퍼블리시
        await localParticipant.setScreenShareEnabled(false).catch(() => {})
        screenMediaRef.current = null
      }
    } catch {}
    setScreenOn(false)
  }

  // getDisplayMedia 직접 호출 → publishTrack 방식 (더 명확한 에러 제어)
  const startScreen = async () => {
    if (!connected) { showToast('아직 방에 연결 중이에요'); return }
    if (isIOS) { showToast('iOS는 화면 공유를 지원하지 않아요'); return }
    if (isStandalone && isMobile) {
      showToast('앱에서는 불가 → Chrome 브라우저에서 열어주세요')
      return
    }
    if (!canScreenShare) { showToast('이 브라우저는 화면 공유를 지원하지 않아요'); return }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 }, cursor: 'always' },
        audio: false,
      })

      const videoTrack = stream.getVideoTracks()[0]
      screenMediaRef.current = videoTrack

      // LiveKit에 직접 publish
      await localParticipant.publishTrack(videoTrack, {
        source: Track.Source.ScreenShare,
        simulcast: false,
      })

      setScreenOn(true)
      setBroadcasting(true)

      // 브라우저 UI의 "공유 중지" 버튼 감지
      videoTrack.addEventListener('ended', () => doStopScreen())

    } catch (e) {
      screenMediaRef.current = null
      if (e.name === 'NotAllowedError') {
        showToast('화면 공유가 취소됐어요')
      } else if (e.name === 'NotSupportedError') {
        showToast('이 환경에서는 화면 공유를 지원하지 않아요')
      } else {
        showToast(`화면 공유 실패: ${e.message || e.name}`)
      }
    }
  }

  const toggleCam = async () => {
    if (screenOn) return
    try {
      if (camOn) {
        const pub = localParticipant.getTrackPublication(Track.Source.Camera)
        if (pub?.track) {
          pub.track.mediaStreamTrack.stop()
          await localParticipant.unpublishTrack(pub.track)
        }
        setCamOn(false)
      } else {
        await localParticipant.setCameraEnabled(true)
        setCamOn(true)
        setFacingMode('user')
      }
    } catch (e) {
      showToast(`카메라 전환 실패: ${e.message || e.name}`)
    }
  }

  const switchCamera = async () => {
    if (!camOn || screenOn) return
    const newFacing = facingMode === 'user' ? 'environment' : 'user'
    try {
      // 새 카메라 스트림 먼저 확보
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: newFacing } },
      })
      const newMediaTrack = stream.getVideoTracks()[0]

      // 기존 트랙 언퍼블리시 (LiveKit React 훅이 감지해 화면 갱신)
      const pub = localParticipant.getTrackPublication(Track.Source.Camera)
      if (pub?.track) {
        pub.track.mediaStreamTrack.stop()
        await localParticipant.unpublishTrack(pub.track)
      }

      // 새 트랙 퍼블리시
      await localParticipant.publishTrack(newMediaTrack, {
        source: Track.Source.Camera,
      })
      setFacingMode(newFacing)
    } catch (e) {
      if (e.name === 'OverconstrainedError') {
        showToast('후면 카메라를 찾을 수 없어요')
      } else {
        showToast(`카메라 전환 실패: ${e.message || e.name}`)
      }
    }
  }

  const toggleMic = async () => {
    try {
      const next = !micOn
      await localParticipant.setMicrophoneEnabled(next)
      setMicOn(next)
    } catch (e) {
      showToast(`마이크 전환 실패: ${e.message || e.name}`)
    }
  }

  const toggleScreen = async () => {
    if (screenOn) {
      await doStopScreen()
    } else {
      const prevCam = camOn
      if (camOn) {
        await localParticipant.setCameraEnabled(false).catch(() => {})
        setCamOn(false)
      }
      await startScreen()
      // 화면공유 실패 시 카메라 복구
      if (!screenMediaRef.current && prevCam) {
        await localParticipant.setCameraEnabled(true).catch(() => {})
        setCamOn(true)
      }
    }
  }

  return (
    <>
      <RoomAudioRenderer />
      {toast && <div className="toast">{toast}</div>}

      <div className="room-page">
        {/* Header */}
        <header className="room-header">
          {connected
            ? <div className="live-badge"><div className="live-dot" />LIVE</div>
            : <div className="live-badge" style={{ borderColor:'rgba(100,116,139,0.4)', color:'#64748b', background:'rgba(100,116,139,0.1)' }}>연결 중...</div>
          }
          <div className="room-title-text">{room.title}</div>
          <div className="room-code-chip" onClick={copyCode} title="클릭해서 복사">{roomId}</div>
          <div className="viewer-count">👥 {participants.length}</div>
          <button className="leave-btn" onClick={onLeave}>
            {isHost ? '방송 종료' : '나가기'}
          </button>
        </header>

        {/* Body */}
        <div className="room-body">
          {/* Video */}
          <div className="video-area">
            <div className="video-container">
              {mainTrack ? (
                <VideoTrack trackRef={mainTrack} />
              ) : (
                <div className="waiting-screen">
                  {isHost ? (
                    <>
                      <span className="waiting-icon">📡</span>
                      <span className="waiting-text">어떻게 방송할까요?</span>
                      <div className="start-options">
                        <button className="btn-source" onClick={startCamera}>
                          <span className="btn-source-icon">📷</span>
                          카메라
                        </button>
                        {canScreenShare && (
                          <button className="btn-source" onClick={startScreen}>
                            <span className="btn-source-icon">🖥️</span>
                            화면 공유
                          </button>
                        )}
                      </div>
                      {!canScreenShare && (
                        <p style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: '0.5rem' }}>
                          화면 공유는 PC에서만 지원돼요
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="waiting-icon">⏳</span>
                      <span className="waiting-text">호스트가 방송을 준비 중이에요...</span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Controls — host only, after broadcast started */}
            {isHost && broadcasting && (
              <div className="controls-bar">
                <button className={`ctrl-btn ${camOn ? 'on' : ''}`} onClick={toggleCam}>
                  <span className="ctrl-icon">📷</span>
                  {camOn ? '카메라 끄기' : '카메라'}
                </button>
                {camOn && !screenOn && (
                  <button className="ctrl-btn" onClick={switchCamera}>
                    <span className="ctrl-icon">🔄</span>
                    {facingMode === 'user' ? '후면' : '전면'}
                  </button>
                )}
                {(canScreenShare || screenOn) && (
                  <button className={`ctrl-btn ${screenOn ? 'on' : ''}`} onClick={toggleScreen}>
                    <span className="ctrl-icon">🖥️</span>
                    {screenOn ? '공유 중' : '화면 공유'}
                  </button>
                )}
                <button className={`ctrl-btn ${micOn ? 'on' : ''}`} onClick={toggleMic}>
                  <span className="ctrl-icon">{micOn ? '🎤' : '🔇'}</span>
                  {micOn ? '마이크' : '마이크 OFF'}
                </button>
                <button className="ctrl-btn danger" onClick={onLeave}>
                  <span className="ctrl-icon">⏹</span>
                  종료
                </button>
              </div>
            )}
          </div>

          {/* Chat */}
          <div className="chat-panel">
            <div className="chat-header">💬 채팅</div>
            <div className="chat-messages">
              {chat.length === 0 && (
                <div className="chat-empty">아직 채팅이 없어요</div>
              )}
              {chat.map(msg => (
                <div key={msg.id} className="chat-msg">
                  <span className={`chat-sender ${msg.isHost ? 'host' : ''}`}>
                    {msg.sender}{msg.isHost ? ' 👑' : ''}
                  </span>
                  <span className="chat-text">{msg.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <div className="chat-input-row">
              <input
                className="chat-input"
                placeholder="메시지..."
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendChat()}
                maxLength={200}
              />
              <button className="chat-send" onClick={sendChat}>전송</button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
