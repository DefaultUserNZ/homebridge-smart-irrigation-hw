/* eslint-env node */
// Original behaviour: no hardware, the HomeKit valve just changes state so
// HomeKit automations can follow it.
import { BaseDriver } from './base.js'

export class VirtualDriver extends BaseDriver {
  describe () { return 'virtual (HomeKit state only)' }
  async setOn (on) { this._emitState(on) }
}
