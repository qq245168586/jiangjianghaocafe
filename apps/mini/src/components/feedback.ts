import { t, icons, Action } from '../resources'
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { busy: Boolean, error: String },
  data: { t, coffee: icons.Coffee },
  methods: {
    retry() {
      if (!this.data.busy && this.data.error) this.triggerEvent(Action.retry)
    },
  },
})
