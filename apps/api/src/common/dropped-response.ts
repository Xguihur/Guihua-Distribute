export class DroppedByExperiment extends Error {
  constructor() {
    super('response dropped after commit by experiment hook');
    this.name = 'DroppedByExperiment';
  }
}
