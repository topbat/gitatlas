import { main } from "./web/src/main";
import { missing } from "./missing";

export function boot(): number {
  missing();
  return main();
}
