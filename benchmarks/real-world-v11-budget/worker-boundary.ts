// Keep the Linux network probe identical to the code exercised by unit tests.
// The worker executes this function with its own fs and network interface inventory.
type NetworkFs = {
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
  readFileSync(path: string, encoding: "utf8"): string;
};
type NetworkAddresses = Record<string, Array<{ address: string; internal: boolean }> | undefined>;
export function networkBoundary(fs: NetworkFs, addresses: NetworkAddresses) {
  const lines = (text: string) => text.trim().split(/\r?\n/).filter(Boolean);
  const fields = (row: string) => row.trim().split(/\s+/);
  // /sys/class/net also includes non-interface control files (e.g. bonding_masters).
  const interfaces = fs.readdirSync("/sys/class/net").sort()
    .filter(name => fs.statSync("/sys/class/net/" + name).isDirectory())
    .map(name => {
      const flags = Number(fs.readFileSync("/sys/class/net/" + name + "/flags", "utf8").trim());
      if (!Number.isSafeInteger(flags) || flags < 0) throw Error("Invalid interface flags");
      return { name, up: (flags & 1) !== 0 };
    });
  const ipv4Routes = lines(fs.readFileSync("/proc/net/route", "utf8")).slice(1).map(row => fields(row)[0]);
  let ipv6Routes: string[] = [];
  try { ipv6Routes = lines(fs.readFileSync("/proc/net/ipv6_route", "utf8")).map(row => fields(row).at(-1)!); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const configured = Object.entries(addresses).flatMap(([name, rows]) => (rows ?? []).map(row => ({ name, ...row })));
  return interfaces.some(row => row.name === "lo" && row.up) &&
    !interfaces.some(row => row.name !== "lo" && row.up) &&
    configured.some(row => row.name === "lo" && row.address === "127.0.0.1" && row.internal) &&
    !configured.some(row => row.name !== "lo" || !row.internal) &&
    ![...ipv4Routes, ...ipv6Routes].some(name => name !== "lo");
}

// The exit code is a bounded, non-secret diagnostic; never print raw worker output.
export function boundaryFailure(status: number | null, stdout: string, markerValid: boolean) {
  if (status === null) return "worker-probe-timeout";
  const reasons: Record<number, string> = {
    91: "worker-host-path", 92: "worker-secret-environment", 93: "worker-root-writable",
    94: "worker-root-error", 95: "worker-network-inventory", 96: "worker-network-policy",
    99: "worker-loopback-bind", 100: "worker-loopback-connect", 101: "worker-external-connect",
    102: "worker-external-error", 103: "worker-network-timeout", 104: "worker-write-probe",
  };
  if (status !== 0) return reasons[status] ?? "worker-probe-process";
  if (stdout.trim() !== "DOCKER_WORKER_OK") return "worker-probe-receipt";
  return markerValid ? null : "worker-write-receipt";
}
