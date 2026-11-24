// "Enable on-device AI": the model download has to start from a click on a normal page.
import { enableOnDevice, onDeviceStatus } from './ai';

const status = document.getElementById('status')!;
const btn = document.getElementById('enable') as HTMLButtonElement;
const bar = document.getElementById('bar') as HTMLProgressElement;

const labels: Record<string, string> = {
  available: 'On-device AI is ready. Your feed is checked on this computer first; only posts it is not sure about can go to the cloud, and only if you allow it.',
  downloadable: 'The on-device model can be downloaded (2 to 4 GB, once). Until then, Plot Armor uses the cloud.',
  downloading: 'The on-device model is downloading…',
  unavailable: "This device or browser can't run on-device AI (needs desktop Chrome, 22 GB free disk, a 4 GB+ GPU or 16 GB RAM). Plot Armor keeps working in cloud mode.",
  'no-api': "This browser has no built-in AI. Plot Armor keeps working in cloud mode.",
};

async function refresh() {
  const s = await onDeviceStatus();
  status.textContent = labels[s] ?? s;
  btn.hidden = !['downloadable', 'downloading'].includes(s);
}

btn.onclick = async () => {
  btn.disabled = true;
  bar.hidden = false;
  try {
    // Progress is "since this page started watching", not share of the model on disk.
    await enableOnDevice((p) => (bar.value = p));
  } catch (e) {
    status.textContent = `Download didn't start: ${(e as Error).message}`;
  }
  btn.disabled = false;
  refresh();
};
refresh();
