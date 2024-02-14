import React from "react"
import { User } from "../types/user"

type LobbyProps = {
  onlineUsers: User[]
  onInvite: (userId: string) => void
  waitingForResponse: { [key: string]: boolean }
  receivedInvites: { [key: string]: boolean }
  onAcceptInvite: (userId: string) => void
}

const Lobby: React.FC<LobbyProps> = ({
  onlineUsers,
  onInvite,
  waitingForResponse,
  receivedInvites,
  onAcceptInvite //dfdfdf
}) => {
  return (
    <div>
      <h2>Online Users</h2>
      <ul>
        {onlineUsers.map((user) => (
          <li key={user._id}>
            {user.email}
            {waitingForResponse[user._id] ? (
              <button disabled>Waiting...</button>
            ) : receivedInvites[user._id] ? (
              <button onClick={() => onAcceptInvite(user._id)}>Accept</button>
            ) : (
              <button onClick={() => onInvite(user._id)}>Invite</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default Lobby
