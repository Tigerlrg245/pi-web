const SOURCE_LABEL = /\n\n\[Pi Web sending device: (Windows PC|Laptop|Phone|Beast|Unknown)\]$/u;

export type DeviceLabel = "Windows PC" | "Laptop" | "Phone" | "Beast" | "Unknown";

export function isDeviceLabel(value: unknown): value is DeviceLabel {
  return typeof value === "string" && SOURCE_LABEL.test(`\n\n[Pi Web sending device: ${value}]`)
    && !/[\r\n]/u.test(value);
}

export function withDeviceLabel(text: string, label: DeviceLabel): string {
  return `${text}\n\n[Pi Web sending device: ${label}]`;
}

export function withoutDeviceLabel(text: string): string {
  return text.replace(SOURCE_LABEL, "");
}
