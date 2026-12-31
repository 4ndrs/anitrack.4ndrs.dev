import { hosted } from './hosted.ts';

export default { fetch: hosted(process.env, fetch) };
