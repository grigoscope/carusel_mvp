/** Normalized, noise-gated RMS for Web Audio byte time-domain samples. */
export function voiceIntensity(samples: ArrayLike<number>): number {
  if(!samples.length)return 0;
  let sum=0;
  for(let i=0;i<samples.length;i++){
    const centered=(samples[i]-128);
    sum+=centered*centered;
  }
  const rms=Math.sqrt(sum/samples.length);
  return Math.min(1,Math.max(0,(rms-3)/42));
}
