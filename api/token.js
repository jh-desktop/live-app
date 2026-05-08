import { AccessToken } from 'livekit-server-sdk'

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method === 'OPTIONS') { res.status(200).end(); return }

  const { room, identity, name, isHost } = req.query
  if (!room || !identity) {
    return res.status(400).json({ error: 'room and identity are required' })
  }

  const at = new AccessToken(
    process.env.LIVEKIT_API_KEY,
    process.env.LIVEKIT_API_SECRET,
    { identity, name: name || identity, ttl: '6h' }
  )

  at.addGrant({
    roomJoin:       true,
    room,
    canPublish:     isHost === 'true',
    canSubscribe:   true,
    canPublishData: true,
  })

  const token = await at.toJwt()
  res.json({ token })
}
