import { WorkerEntrypoint } from "cloudflare:workers";
import { enqueue, describeAssistant } from "./edgechat.js";
export { default } from "./index.js";

export class EdgeChatGateway extends WorkerEntrypoint {
  async describe(instance) {
    return describeAssistant(this.env, instance);
  }

  async enqueue(message) {
    return enqueue(this.env, message);
  }
}
