import { t, icons } from '../resources'
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { customer: Object },
  data: { t, pin: icons.MapPin },
})
