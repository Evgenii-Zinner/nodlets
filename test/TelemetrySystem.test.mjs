import assert from "node:assert/strict";
import test from "node:test";
import { ResourceSystem } from "../public/ResourceSystem.js";
import { TelemetrySystem } from "../public/TelemetrySystem.js";

test("TelemetrySystem - Initialization and Validation", async (t) => {
	await t.test("initializes zero-allocation buffers and zero counters", () => {
		const telemetry = new TelemetrySystem();

		assert.equal(telemetry.windowSeconds, 4);
		assert.equal(telemetry.historySeconds, 60);
		assert.equal(telemetry.sampleInterval, 0.5);
		assert.equal(telemetry.bucketCount, 8);
		assert.equal(telemetry.historyLength, 120);
		assert.ok(telemetry.windowBuckets instanceof Uint32Array);
		assert.ok(telemetry.history instanceof Float32Array);
		assert.equal(telemetry.currentPPS, 0);
		assert.equal(telemetry.getEfficiency(), null);
	});

	await t.test("rejects non-positive timing parameters", () => {
		assert.throws(() => new TelemetrySystem({ windowSeconds: 0 }), RangeError);
		assert.throws(
			() => new TelemetrySystem({ historySeconds: -5 }),
			RangeError,
		);
		assert.throws(() => new TelemetrySystem({ sampleInterval: 0 }), RangeError);
	});
});

test("TelemetrySystem - Rolling PPS and 500ms Sampling", async (t) => {
	await t.test("does not fire a sample before sampleInterval elapses", () => {
		const telemetry = new TelemetrySystem();
		telemetry.recordHarvested(5);

		assert.equal(telemetry.update(0.25), false);
		assert.equal(telemetry.currentPPS, 0);
		assert.equal(telemetry.update(0.25), true);
		assert.equal(telemetry.currentPPS, 10);
	});

	await t.test(
		"rolls old packets out after the 4-second window expires",
		() => {
			const telemetry = new TelemetrySystem({
				windowSeconds: 4,
				historySeconds: 60,
				sampleInterval: 0.5,
			});

			telemetry.recordHarvested(8);
			// Fill the full 4-second window (8 * 0.5s ticks)
			for (let i = 0; i < 8; i++) {
				assert.equal(telemetry.update(0.5), true);
			}
			assert.equal(telemetry.currentPPS, 2);

			// Next tick evicts the initial bucket containing 8 packets
			assert.equal(telemetry.update(0.5), true);
			assert.equal(telemetry.currentPPS, 0);
		},
	);
});

test("TelemetrySystem - Efficiency Rating", async (t) => {
	await t.test("calculates salvaged vs lost efficiency percentage", () => {
		const telemetry = new TelemetrySystem();
		telemetry.recordEmitted(20);
		telemetry.recordHarvested(15);
		telemetry.recordLost(1);

		const efficiency = telemetry.getEfficiency();
		assert.ok(Math.abs(efficiency - 93.75) < 1e-9);
	});

	await t.test("ignores non-positive counts", () => {
		const telemetry = new TelemetrySystem();
		telemetry.recordEmitted(0);
		telemetry.recordHarvested(-2);
		telemetry.recordLost(0);

		assert.equal(telemetry.packetsEmitted, 0);
		assert.equal(telemetry.packetsHarvested, 0);
		assert.equal(telemetry.packetsLost, 0);
		assert.equal(telemetry.getEfficiency(), null);
	});
});

test("TelemetrySystem - Sparkline Ring Buffer", async (t) => {
	await t.test("formats chronological 60s polyline and wraps cleanly", () => {
		const telemetry = new TelemetrySystem({
			windowSeconds: 1,
			historySeconds: 2,
			sampleInterval: 0.5,
		});

		// Empty sparkline stays flat along the bottom edge (y = 23 for height = 24)
		assert.equal(
			telemetry.getSparklinePoints(120, 24),
			"0.0,23.0 40.0,23.0 80.0,23.0 120.0,23.0",
		);

		telemetry.recordHarvested(2); // 0.5s -> 4 PPS
		telemetry.update(0.5);
		const afterOne = telemetry.getSparklinePoints(120, 24).split(" ");
		assert.equal(afterOne.length, 4);
		assert.equal(afterOne[0], "0.0,23.0");
		assert.equal(afterOne[3], "120.0,1.0");

		// Wrap past historyLength (4)
		for (let i = 0; i < 6; i++) telemetry.update(0.5);
		assert.equal(telemetry.historyCount, 4);
		const afterIdle = telemetry.getSparklinePoints(120, 24);
		assert.equal(afterIdle, "0.0,23.0 40.0,23.0 80.0,23.0 120.0,23.0");
	});
});

test("ResourceSystem - tracks packetsLost on unintercepted delivery", () => {
	const resources = new ResourceSystem(10);
	const world = { width: 1000, height: 1000 };
	resources.spawnServer(100, 100, 500, 0);
	resources.spawnPacket(95, 95, 100, 100, 25);
	resources.initGrid(world.width, world.height);
	resources.updateGrid();

	assert.equal(resources.packetsLost, 0);
	resources.update(0.1, world);
	assert.equal(resources.packetsLost, 1);
	assert.equal(resources.activePacketCount, 0);
});
