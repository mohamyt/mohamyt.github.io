# Mohammed Taha

Source for [mohamyt.github.io](https://mohamyt.github.io/), my professional website with an interactive retinal-wave background.

## Retinal-wave model attribution

The background visualization is inspired by the retinal-wave model of **Keith B. Godfrey and Nicholas V. Swindale**:

Godfrey, K. B., & Swindale, N. V. (2007). *Retinal Wave Behavior through Activity-Dependent Refractory Periods*. **PLoS Computational Biology, 3**(11), e245. [https://doi.org/10.1371/journal.pcbi.0030245](https://doi.org/10.1371/journal.pcbi.0030245).

The JavaScript implementation draws on the paper's local excitation and activity-dependent refractory mechanisms. It is an independent visual adaptation, with changes for browser performance, a screen-filling periodic domain, time scaling, burst initiation, and interactive stimulation. Visitors can also disable automatic activations in immersive mode.

These visual and interaction changes are specific to this website. The visualization is not a calibrated reproduction of the paper's quantitative results.

A linked author credit appears in the expanded background controls, and the simulation worker retains its source-level citation.

## Optical-flow view

In **Retinal waves demo → Wave controls → Optical flow**, a coarse-to-fine Lucas–Kanade estimator visualizes apparent motion between activity frames. Hue shows direction, stronger color indicates faster motion, and white indicates no estimated flow. This is an image-based estimate, not simulation ground truth or an additional result from the Godfrey–Swindale model.

The flow grid adapts to calculation time, with higher detail on capable devices. The legend can be dismissed with its × button for the remainder of the page visit. The default background remains the original black-and-white waves.
