import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { signOut } from 'firebase/auth'
import {
  collection, onSnapshot, setDoc, doc,
  serverTimestamp, query, where,
} from 'firebase/firestore'
import { auth, db } from '../firebase'

function genCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

export default function LobbyPage({ user }) {
  const navigate = useNavigate()
  const [rooms, setRooms]           = useState([])
  const [showCreate, setShowCreate] = useState(false)
  const [showJoin, setShowJoin]     = useState(false)
  const [title, setTitle]           = useState('')
  const [joinCode, setJoinCode]     = useState('')
  const [creating, setCreating]     = useState(false)

  useEffect(() => {
    const q = query(collection(db, 'rooms'), where('live', '==', true))
    return onSnapshot(q, snap => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      list.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0))
      setRooms(list)
    }, err => console.error('rooms query error:', err))
  }, [])

  const createRoom = async () => {
    if (!title.trim() || creating) return
    setCreating(true)
    try {
      const code = genCode()
      await setDoc(doc(db, 'rooms', code), {
        title:    title.trim(),
        hostUid:  user.uid,
        hostName: user.displayName || user.email,
        hostPhoto: user.photoURL || '',
        createdAt: serverTimestamp(),
        live: true,
      })
      navigate(`/room/${code}`, { state: { isHost: true } })
    } finally {
      setCreating(false)
    }
  }

  const joinRoom = (code) => {
    const c = (code || joinCode).trim().toUpperCase()
    if (c) navigate(`/room/${c}`)
  }

  return (
    <div className="lobby-page">
      {/* Header */}
      <header className="lobby-header">
        <div className="lobby-logo">Live<span>Space</span></div>
        <div className="lobby-user">
          {user.photoURL && <img src={user.photoURL} alt="" className="user-avatar" />}
          <span className="user-name">{user.displayName || user.email}</span>
          <button className="logout-btn" onClick={() => signOut(auth)}>로그아웃</button>
        </div>
      </header>

      {/* Body */}
      <div className="lobby-body">
        <div className="lobby-cta">
          <button className="btn-start" onClick={() => setShowCreate(true)}>
            📡 방송 시작하기
          </button>
          <button className="btn-join-code" onClick={() => setShowJoin(true)}>
            🔑 코드로 입장
          </button>
        </div>

        <div className="section-label">라이브 방송</div>

        {rooms.length === 0 ? (
          <div className="empty-rooms">
            <span className="empty-icon">📺</span>
            현재 진행 중인 방송이 없어요.<br />
            첫 번째 방송을 시작해보세요!
          </div>
        ) : (
          <div className="rooms-grid">
            {rooms.map(room => (
              <div key={room.id} className="room-card" onClick={() => joinRoom(room.id)}>
                <div className="live-badge"><div className="live-dot" />LIVE</div>
                <div className="room-card-title">{room.title}</div>
                <div className="room-card-meta">
                  {room.hostPhoto && <img src={room.hostPhoto} alt="" className="room-card-avatar" />}
                  {room.hostName}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create modal */}
      {showCreate && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowCreate(false)}>
          <div className="modal">
            <div className="modal-title">📡 방송 시작하기</div>
            <input
              className="modal-input"
              placeholder="방송 제목을 입력하세요"
              value={title}
              onChange={e => setTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && createRoom()}
              autoFocus
            />
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setShowCreate(false)}>취소</button>
              <button className="btn-confirm" onClick={createRoom} disabled={!title.trim() || creating}>
                {creating ? '생성 중...' : '시작하기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Join modal */}
      {showJoin && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setShowJoin(false)}>
          <div className="modal">
            <div className="modal-title">🔑 코드로 입장</div>
            <input
              className="modal-input"
              placeholder="방 코드 6자리 입력 (예: A1B2C3)"
              value={joinCode}
              onChange={e => setJoinCode(e.target.value.toUpperCase())}
              onKeyDown={e => e.key === 'Enter' && joinRoom()}
              maxLength={6}
              autoFocus
            />
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setShowJoin(false)}>취소</button>
              <button className="btn-confirm" onClick={() => joinRoom()} disabled={joinCode.trim().length < 6}>
                입장하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
