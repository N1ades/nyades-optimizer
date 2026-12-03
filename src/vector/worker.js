import {optimize} from '../../vendor/svgo/svgo.browser.js'

// Explicit plugins retain document IDs, external CSS selectors, viewBox and animation targets.
self.onmessage = ({data}) => {
  try {
    const {source,precision,passes,animated} = data
    const plugins = ['removeDoctype','removeXMLProcInst','removeComments','cleanupAttrs']
    plugins.push({name:'cleanupNumericValues',params:{floatPrecision:precision}})
    if (!animated) plugins.push(
      'convertColors',
      {name:'convertPathData',params:{floatPrecision:precision,applyTransforms:false}}
    )
    let result=source
    for (let i=0;i<passes;i++) {
      const next=optimize(result,{floatPrecision:precision,plugins}).data
      if (next.length >= result.length) break
      result=next
    }
    self.postMessage({result})
  } catch(error) {
    self.postMessage({error:error.message})
  }
}
