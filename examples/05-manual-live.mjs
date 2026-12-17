// Call from an explicit user gesture. The caller supplies one authorized tab,
// its masks and policy-enforcing dispatcher. Never embed a developer key in a public bundle.
import { createLiveSession } from "@opendive/stream/live"
import { attachVideo } from "@opendive/stream/browser"

export function manualLive({ apiKey, tabId, videoTrack, masks, host }) {
  const live = createLiveSession({
    sourceId: String(tabId), apiKey, masks,
    tools: [{
      name: "advance_slide",
      description: "Go to the next slide in the current presentation.",
      parameters: { type: "object", properties: {} },
      execute: (_, { sourceId, signal }) => host.approveAndAdvance(sourceId, signal),
    }],
    onEvent: event => host.render(event),
  })

  function stop() {
    live.close()
    if (videoTrack.readyState !== "ended") videoTrack.stop()
  }

  void live.done.then(stop)
  return {
    async start() {
      try {
        await live.start()
        const capture = await attachVideo(live.stream, videoTrack)
        void capture.done.catch(error => host.render({ type: "error", error })).finally(stop)
      } catch (error) {
        stop()
        throw error
      }
    },
    send(text) { live.send(text, { withNextFrame: true }) },
    stop, // also call on navigation, target change or host disposal
  }
}
