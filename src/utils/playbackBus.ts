type TimeListener = (timeSec: number) => void;

class PlaybackBus {
  private currentTime = 0;
  private listeners = new Set<TimeListener>();

  getTime(): number {
    return this.currentTime;
  }

  emit(timeSec: number): void {
    this.currentTime = timeSec;
    this.listeners.forEach((fn) => fn(timeSec));
  }

  subscribe(fn: TimeListener): () => void {
    this.listeners.add(fn);
    fn(this.currentTime);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const playbackBus = new PlaybackBus();
