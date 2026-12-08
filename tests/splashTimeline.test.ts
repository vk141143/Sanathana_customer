import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { singlePlayGif, splashState, BLOOM_START, BLOOM_DURATION, SPLASH_FRAMES, CHARIOT_FRAME_MS } from '../src/lib/splashTimeline';
test('ordered frames and coordinated five-second timeline', () => {
 assert.equal(SPLASH_FRAMES.length,17);
 assert.equal(SPLASH_FRAMES[0],'/splash_screen/frame_001.jpg');
 assert.equal(SPLASH_FRAMES.at(-1),'/splash_screen/frame_017.jpg');
 SPLASH_FRAMES.forEach((path,index)=>{assert.ok(readFileSync(`public${path}`).length);assert.equal(splashState(index*CHARIOT_FRAME_MS + 0.001).frame,index);});
 assert.equal(splashState(9*CHARIOT_FRAME_MS).hv,0);
 assert.ok(splashState(9*CHARIOT_FRAME_MS+10).hv>0);
 assert.equal(splashState(2200).frame,16);
 assert.equal(BLOOM_START+BLOOM_DURATION,4300);
 assert.equal(splashState(4300).staticLogo,0);
 assert.equal(splashState(4650).staticLogo,1);
 assert.equal(splashState(5000).buttons,1);
 assert.equal(splashState(5000).inserted,1);
});
test('single-play GIF preserves every byte except the loop extension',async()=>{
 const bytes=readFileSync('public/splash_screen/Blue Lotus Blooming Animation (1).gif');
 const result=Buffer.from(await singlePlayGif(bytes).arrayBuffer());
 const index=bytes.indexOf('NETSCAPE2.0')-3;
 assert.equal(result.length,bytes.length-19);
 assert.deepEqual(result,Buffer.concat([bytes.subarray(0,index),bytes.subarray(index+19)]));
 assert.equal(result.indexOf('NETSCAPE2.0'),-1);
});
