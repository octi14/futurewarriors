const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("fwDesktop", {
  platform: process.platform,
  baked: true,
});
