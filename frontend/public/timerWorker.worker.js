let intervalId

self.onmessage = function (event) {
  const { type, duration } = event.data
  console.log("Worker received:", type, duration)

  if (type === "start") {
    // Clear any existing interval before starting a new one
    if (intervalId) {
      clearInterval(intervalId)
    }

    let remainingTime = duration
    intervalId = setInterval(() => {
      remainingTime -= 1000
      postMessage(remainingTime)
      if (remainingTime <= 0) {
        clearInterval(intervalId)
        postMessage(0)
      }
    }, 1000)
  } else if (type === "stop") {
    clearInterval(intervalId)
  }
}
