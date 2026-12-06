// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {PayPerCallGateway} from "../src/PayPerCallGateway.sol";

contract DeployPayPerCall is Script {
    address public constant DEFAULT_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (PayPerCallGateway gateway) {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address tusd8Address = vm.envOr("TUSD8_ADDRESS", DEFAULT_TUSD8);

        vm.startBroadcast(deployerPrivateKey);

        gateway = new PayPerCallGateway(tusd8Address);

        uint256 ep1 = gateway.registerEndpoint(50_000, "ipfs://paypercall-alpha-signal-v1");
        uint256 ep2 = gateway.registerEndpoint(100_000, "ipfs://paypercall-market-intel-v1");

        vm.stopBroadcast();

        console.log("PayPerCallGateway deployed at:", address(gateway));
        console.log("tUSD8 token address:", tusd8Address);
        console.log("Registered Endpoint #1 (50_000 / 0.05 tUSD8):", ep1);
        console.log("Registered Endpoint #2 (100_000 / 0.10 tUSD8):", ep2);
    }
}
