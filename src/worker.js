import { WorkerEntrypoint } from "cloudflare:workers";
import { enqueue } from "./edgechat.js";
export { default } from "./index.js";

export class EdgeChatGateway extends WorkerEntrypoint {
  async enqueue(message) {
    return enqueue(this.env, message);
  }
}
