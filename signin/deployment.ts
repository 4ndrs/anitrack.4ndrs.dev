import { disabled, hosted } from './hosted.ts';

// Activating the functions requires a separately reviewed build.
const approved = false;
export default { fetch: approved ? hosted(process.env, fetch) : disabled };
