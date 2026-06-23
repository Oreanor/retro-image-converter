import type { Device } from '../types'
import { nesDevice } from './nes'
import { megaDriveDevice, masterSystemDevice } from './sega'
import { snesDevice } from './snes'
import { zxSpectrumDevice } from './zxSpectrum'

export const DEVICES: Device[] = [
  zxSpectrumDevice,
  nesDevice,
  masterSystemDevice,
  megaDriveDevice,
  snesDevice,
]

export function getDevice(id: string): Device {
  return DEVICES.find((d) => d.id === id) ?? DEVICES[0]
}
