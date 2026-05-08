import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from './firebase'
import LoginPage  from './pages/LoginPage'
import LobbyPage  from './pages/LobbyPage'
import RoomPage   from './pages/RoomPage'

export default function App() {
  const [user, setUser] = useState(undefined)

  useEffect(() => onAuthStateChanged(auth, u => setUser(u)), [])

  if (user === undefined) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'100vh', background:'#07070f' }}>
      <div className="spinner" />
    </div>
  )

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/"           element={user ? <LobbyPage user={user} /> : <LoginPage />} />
        <Route path="/room/:id"   element={user ? <RoomPage  user={user} /> : <Navigate to="/" />} />
        <Route path="*"           element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  )
}
