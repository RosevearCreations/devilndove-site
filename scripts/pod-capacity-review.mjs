import {pathToFileURL} from 'node:url';
import {review} from '../public/js/pod-review.js';
export {review,stage,quote} from '../public/js/pod-review.js';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  let input='';
  process.stdin.setEncoding('utf8');
  for await(const part of process.stdin){input+=part;if(input.length>1000000)throw Error('INPUT_LIMIT')}
  console.log(JSON.stringify(review(JSON.parse(input)),null,2));
 }catch(e){console.error(/^[A-Z_]+$/.test(e.message)?e.message:'INVALID_REVIEW');process.exitCode=1}
}
