import { ethers, network } from "hardhat";
import * as dotenv from "dotenv";
dotenv.config();

async function main() {
  console.log("Network:", network.name);
  const signers = await ethers.getSigners();
  console.log("Available signers:", signers.length);
  if (signers.length === 0) {
    console.error("No signers available. Check PRIVATE_KEY in .env");
    process.exit(1);
  }

  const deployer = signers[0];
  console.log("Deploying AcademicCertificate contract with account:", deployer.address);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Account balance:", ethers.formatEther(balance), "ETH");

  const Factory = await ethers.getContractFactory("AcademicCertificate");
  const contract = await Factory.deploy(deployer.address);
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  console.log("\nAcademicCertificate deployed successfully to address:", contractAddress);
  console.log("Update .env with: CONTRACT_ADDRESS=" + contractAddress);

  const ISSUER_ROLE = await contract.ISSUER_ROLE();
  console.log("Default admin and issuer role assigned to:", deployer.address);
  console.log("ISSUER_ROLE hash:", ISSUER_ROLE);
}

main().catch((error) => {
  console.error("Deployment failed:", error);
  process.exitCode = 1;
});
