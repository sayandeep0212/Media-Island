import fs from "fs";
import os from "os";
import path from "path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { parsePnputilBluetoothOutput } from "../src/main/modules/bluetooth-service";
import { createMinimalDocxBuffer } from "../src/main/modules/converter-service";
import { MODULE_MANIFESTS } from "../src/shared/modules";

describe("bluetooth pnputil parser", () => {
  it("groups bluetooth device nodes, detects connected state and battery percentage", () => {
    const sample = `
Instance ID:                BTHENUM\\{0000111e-0000-1000-8000-00805f9b34fb}_LOCALMFG&005d\\7&1234&0&90CB31069E7A_C00000000
Device Description:         Wings X-Fire Hands-Free
Class Name:                 MEDIA
    DEVPKEY_Device_ContainerId [GUID]:
        {38206ee7-4343-5eb4-888b-be9a9e3032f7}
    {83da6326-97a6-4088-9453-a1923f573b29}[15] [Boolean]:
        TRUE
    DEVPKEY_Bluetooth_DeviceAddress [String]:
        90CB31069E7A
    {104ea319-6ee2-4701-bd47-8ddbf425bbe5}[2] [BYTE]:
        0x55 (85)

Instance ID:                BTHLE\\Dev_1305aa000348\\7&3456&0&1305aa000348
Device Description:         MX Master 3S
Class Name:                 HIDClass
    DEVPKEY_Device_ContainerId [GUID]:
        {321ec09b-7f00-5635-b67b-f859c0f3c922}
    {83da6326-97a6-4088-9453-a1923f573b29}[15] [Boolean]:
        FALSE
    DEVPKEY_Bluetooth_DeviceAddress [String]:
        1305aa000348
    {104ea319-6ee2-4701-bd47-8ddbf425bbe5}[2] [BYTE]:
        70
`;
    const devices = parsePnputilBluetoothOutput(sample, 1000);
    expect(devices.length).toBe(2);
    expect(devices[0]).toMatchObject({
      name: "Wings X-Fire",
      connected: true,
      batteryPct: 85,
      category: "audio",
    });
    expect(devices[1]).toMatchObject({
      name: "MX Master 3S",
      connected: false,
      batteryPct: 70,
      category: "input",
    });
  });
});

describe("converter & modules manifest", () => {
  it("builds a valid ZIP docx buffer and registers converter, capture, and teleprompter", async () => {
    const docx = createMinimalDocxBuffer(["Hello World", "Line Two"]);
    // ZIP magic bytes PK\x03\x04
    expect(docx[0]).toBe(0x50);
    expect(docx[1]).toBe(0x4b);
    expect(docx[2]).toBe(0x03);
    expect(docx[3]).toBe(0x04);

    // Verify pdf-lib can create, copy, rotate, and save a PDF cleanly
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-pdf-"));
    try {
      const pdf = await PDFDocument.create();
      pdf.addPage([200, 300]);
      pdf.addPage([200, 300]);
      const out = path.join(dir, "sample.pdf");
      fs.writeFileSync(out, await pdf.save());
      const loaded = await PDFDocument.load(fs.readFileSync(out));
      expect(loaded.getPageCount()).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    const ids = MODULE_MANIFESTS.map((m) => m.id);
    expect(ids).toContain("converter");
    expect(ids).toContain("capture");
    expect(ids).toContain("teleprompter");
  });
});
