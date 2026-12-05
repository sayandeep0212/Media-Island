const { spawn } = require("child_process");
const path = require("path");

const electronBin = require("electron");
const appDir = path.resolve(__dirname, "..");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const args = [appDir, ...process.argv.slice(2)];
const child = spawn(electronBin, args, {
  stdio: "inherit",
  env,
  windowsHide: false,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
