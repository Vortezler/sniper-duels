// The match clock. Timers in a worker keep running at full rate when the tab is in the
// background, where the page's own timers are throttled; the host's simulation would
// otherwise stall whenever its player switches tabs. Each message carries the time, and the
// page runs however many 1/64 s ticks are due.
let timer = 0;

function pulse() {
  postMessage(performance.now());
}

self.onmessage = (event: MessageEvent<'start' | 'stop'>) => {
  clearInterval(timer);
  if (event.data === 'start') timer = setInterval(pulse, 8) as unknown as number;
};
