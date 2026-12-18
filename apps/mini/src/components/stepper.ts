import { icons, Action, quantityAllowed } from '../resources'
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { quantity: Number, max: Number },
  data: { plus: icons.Plus, minus: icons.Minus },
  methods: {
    decrease() {
      const { quantity, max } = this.data
      if (Number.isSafeInteger(max) && max >= 0 && Number.isSafeInteger(quantity) && quantity > 1)
        this.triggerEvent(Action.change, { value: quantity - 1 })
    },
    increase() {
      const { quantity, max } = this.data
      if (quantityAllowed(quantity, max) && quantity < max)
        this.triggerEvent(Action.change, { value: quantity + 1 })
    },
  },
})
