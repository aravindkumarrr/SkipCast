export interface YouTubePlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(s: number, allow: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getVideoLoadedFraction(): number
  getPlayerState(): number
  setVolume(n: number): void
  mute(): void
  unMute(): void
  setPlaybackRate(n: number): void
  getAvailablePlaybackRates(): number[]
  setPlaybackQuality?(quality: string): void
  destroy(): void
}
type YT = {
  Player: new (
    node: HTMLElement,
    config: {
      videoId: string
      playerVars: Record<string, number | string>
      events: {
        onReady: (event: { target: YouTubePlayer }) => void
        onError: (event: { data: number }) => void
        onStateChange: (event: { data: number }) => void
      }
    },
  ) => YouTubePlayer
}
declare global {
  interface Window {
    YT?: YT
    onYouTubeIframeAPIReady?: () => void
  }
}
let loading: Promise<YT> | undefined
export function youtube(): Promise<YT> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!loading)
    loading = new Promise<YT>((resolve, reject) => {
      const script = document.createElement('script')
      const timeout = window.setTimeout(fail, 12000)
      function fail() {
        window.clearTimeout(timeout)
        script.remove()
        reject(
          Error('The YouTube player could not load. Check your connection.'),
        )
      }
      window.onYouTubeIframeAPIReady = () => {
        window.clearTimeout(timeout)
        if (window.YT?.Player) resolve(window.YT)
        else fail()
      }
      script.src = 'https://www.youtube.com/iframe_api'
      script.onerror = fail
      document.head.append(script)
    }).catch((error) => {
      loading = undefined
      throw error
    })
  return loading
}
