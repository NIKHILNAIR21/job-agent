import fs from "fs";
import path from "path";
import type { Profile } from "./types";

export function loadProfile(): Profile {
  const file = path.join(process.cwd(), "profile.json");
  return JSON.parse(fs.readFileSync(file, "utf8")) as Profile;
}
