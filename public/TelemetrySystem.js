/**
 * TelemetrySystem - Zero-allocation rolling network throughput and efficiency tracker
 */
export class TelemetrySystem {
	constructor(options = {}) {
		this.windowSeconds = options.windowSeconds ?? 4;
		this.historySeconds = options.historySeconds ?? 60;
		this.sampleInterval = options.sampleInterval ?? 0.5;

		if (
			!(this.windowSeconds > 0) ||
			!(this.historySeconds > 0) ||
			!(this.sampleInterval > 0)
		) {
			throw new RangeError("Telemetry intervals must be positive numbers");
		}

		this.bucketCount = Math.max(
			1,
			Math.round(this.windowSeconds / this.sampleInterval),
		);
		this.windowBuckets = new Uint32Array(this.bucketCount);
		this.bucketIndex = 0;

		this.historyLength = Math.max(
			1,
			Math.round(this.historySeconds / this.sampleInterval),
		);
		this.history = new Float32Array(this.historyLength);
		this.historyIndex = 0;
		this.historyCount = 0;

		this.sampleAccumulator = 0;
		this.elapsed = 0;
		this.currentPPS = 0;

		this.packetsEmitted = 0;
		this.packetsHarvested = 0;
		this.packetsLost = 0;
	}

	recordEmitted(count = 1) {
		if (count > 0) this.packetsEmitted += count;
	}

	recordHarvested(count = 1) {
		if (count > 0) {
			this.packetsHarvested += count;
			this.windowBuckets[this.bucketIndex] += count;
		}
	}

	recordLost(count = 1) {
		if (count > 0) this.packetsLost += count;
	}

	/**
	 * Advances telemetry clock. Returns true when a sample tick fires so callers
	 * only update DOM/sparkline elements every sampleInterval seconds (250-500ms).
	 */
	update(deltaTime) {
		if (!(deltaTime > 0)) return false;

		this.elapsed += deltaTime;
		this.sampleAccumulator += deltaTime;

		let sampled = false;
		while (this.sampleAccumulator >= this.sampleInterval) {
			this.sampleAccumulator -= this.sampleInterval;
			this._recordSample();
			sampled = true;
		}
		return sampled;
	}

	_recordSample() {
		let total = 0;
		for (let i = 0; i < this.bucketCount; i++) {
			total += this.windowBuckets[i];
		}

		const activeWindow = Math.max(
			this.sampleInterval,
			Math.min(this.elapsed, this.bucketCount * this.sampleInterval),
		);
		const pps = total / activeWindow;
		this.currentPPS = pps;

		this.history[this.historyIndex] = pps;
		this.historyIndex = (this.historyIndex + 1) % this.historyLength;
		if (this.historyCount < this.historyLength) {
			this.historyCount++;
		}

		this.bucketIndex = (this.bucketIndex + 1) % this.bucketCount;
		this.windowBuckets[this.bucketIndex] = 0;
	}

	getEfficiency() {
		const resolved = this.packetsHarvested + this.packetsLost;
		if (resolved === 0) return null;
		return (this.packetsHarvested / resolved) * 100;
	}

	/**
	 * Formats the 60-second history ring buffer as an SVG polyline points string.
	 */
	getSparklinePoints(width = 120, height = 24) {
		const count = this.historyLength;
		const pad = 1;
		const usableHeight = Math.max(1, height - pad * 2);
		const stepX = count > 1 ? width / (count - 1) : width;

		let maxPPS = 1;
		for (let i = 0; i < this.historyCount; i++) {
			const idx =
				(this.historyIndex - this.historyCount + i + count) % count;
			if (this.history[idx] > maxPPS) maxPPS = this.history[idx];
		}

		const points = new Array(count);
		const emptySlots = count - this.historyCount;
		for (let i = 0; i < count; i++) {
			let value = 0;
			if (i >= emptySlots) {
				const offset = i - emptySlots;
				const idx =
					(this.historyIndex - this.historyCount + offset + count) % count;
				value = this.history[idx];
			}
			const x = i * stepX;
			const y = height - pad - (value / maxPPS) * usableHeight;
			points[i] = `${x.toFixed(1)},${y.toFixed(1)}`;
		}
		return points.join(" ");
	}
}
