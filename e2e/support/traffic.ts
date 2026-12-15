import { expect, type Page } from "@playwright/test"

// Records everything the backend sends to one page: Socket.io frames received
// over the WebSocket, plus the bodies of fetch/XHR responses (REST calls and
// Socket.io's HTTP long-polling before it upgrades). Listeners live on the Page,
// so they keep recording across reloads.
//
// Start it before the page navigates, or early messages are missed.
export class Traffic {
  private readonly messages: string[] = []
  private readonly pendingBodies: Promise<void>[] = []

  constructor(page: Page) {
    page.on("websocket", (socket) => {
      socket.on("framereceived", ({ payload }) => {
        this.messages.push(typeof payload === "string" ? payload : payload.toString("utf8"))
      })
    })
    page.on("response", (response) => {
      if (!["fetch", "xhr"].includes(response.request().resourceType())) return
      this.pendingBodies.push(
        response.text().then(
          (body) => {
            this.messages.push(body)
          },
          // Bodies of redirects and aborted requests can't be read; nothing to check.
          () => undefined
        )
      )
    })
  }

  // The first message (frame or response body) containing `text`, if any.
  private async firstContaining(text: string): Promise<string | undefined> {
    await Promise.all(this.pendingBodies)
    return this.messages.find((message) => message.includes(text))
  }

  // The page received `text` somewhere. The positive control for
  // expectNeverReceived: proves the recording caught the messages that matter.
  async expectReceived(text: string) {
    expect(await this.firstContaining(text), `a message containing "${text}"`).toBeDefined()
  }

  // On failure, reports the offending message itself.
  async expectNeverReceived(text: string) {
    expect(await this.firstContaining(text), `a message containing "${text}"`).toBeUndefined()
  }
}
