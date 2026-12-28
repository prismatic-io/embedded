import { openSession } from "./loader.mjs";
const session = await openSession();
console.log(JSON.stringify({ consumer: "plain-node", ...session.score({ points: 3 }) }));
