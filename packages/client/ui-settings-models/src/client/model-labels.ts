/** Read a quantization label from the filename without claiming exact effective bit width. */
export function modelQuantization(name:string):string|undefined {
  return name.match(/(?:^|[-.])(IQ\d_[A-Z0-9_]+|Q\d_[A-Z0-9_]+|Q\d|BF16|F16|F32)(?=[-.]|$)/i)?.[1]
}
